"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as maplibregl from "maplibre-gl";
import type { Map as MapLibreMap } from "maplibre-gl";
import type { FeatureCollection, Point } from "geojson";
import { WilayahMap, type MapFocus } from "../../../kabupaten/map";
import type { Facility, Family, Project } from "./mesin/jenis.ts";
import { FAMILY_COLOR } from "./format.ts";
import { indexBoundaries, pointDistribution, type Boundaries } from "../../../katalog/spatial";

/** Usulan proyek dari sistem (mis. hasil `usulkanProyek`): ditampilkan sebagai penanda berbingkai putus-putus yang dapat difokus dan diklik. */
export interface PenandaUsulan { id: string; nama: string; lon: number; lat: number; ikon?: string; lon2?: number; lat2?: number; terpilih?: boolean }
/** Proyek berbasis templat (pelabuhan, rumah sakit, jalan, ...) yang sudah dipasang: penanda berikon; koridor ruas jaringan digambar sebagai garis lon,lat → lon2,lat2. */
export interface PenandaProyekUmum { id: string; nama: string; lon: number; lat: number; ikon?: string; lon2?: number; lat2?: number }
/** Simbol teks per nama ikon templat (tanpa berkas gambar). */
export const GLIF_IKON: Record<string, string> = { anchor: "⚓", hospital: "+", bus: "B", plane: "✈", road: "═", factory: "▲", store: "P", "shopping-bag": "M", droplet: "◆" };
/** Bobot zona pengaruh proyek (0–1) per desa: digambar sebagai halo putus-putus pada desa. */
export interface HaloDesa { zoneId: string; bobot: number }

export interface PetaProps {
  warnaZona: Record<string, string>;
  zonaTerpilih?: string;
  fasilitas: Facility[];
  proyek: Project[];
  draft?: Project | null;
  /** Keluarga yang titik fasilitasnya digambar (satu keluarga aktif, atau beberapa/semua). */
  keluargaTampil: Family[];
  /** Perbaikan kesenjangan per desa (pp; positif = membaik). Bila diberikan, desa yang berubah diberi pola (garis miring = membaik, titik = memburuk) selain warna. */
  selisihZona?: Record<string, number | null>;
  halo?: HaloDesa[];
  /** Desa yang berubah menurut mesin (id zona; dari indeksDesaBerubah): diberi garis tepi putih agar jumlah desa di pita dan legenda terlihat di peta. */
  sorot?: readonly string[];
  proyekUmum?: PenandaProyekUmum[];
  /** Penanda proyek yang baru dipasang: animasi singkat dan label nama. */
  penandaBaru?: { key: string; nama: string; lon: number; lat: number } | null;
  usulan?: PenandaUsulan[];
  /** Titik tetap berlabel (mis. pelabuhan Kendal): penanda berbentuk belah ketupat dengan nama. */
  titikTetap?: { id: string; nama: string; lon: number; lat: number }[];
  onUsulan?: (id: string) => void;
  fasilitasTerpilih?: string;
  focus?: MapFocus;
  menempatkan: boolean;
  onZona: (id: string) => void;
  onFasilitas: (id: string) => void;
  onTitik: (lon: number, lat: number) => void;
}

const emptyRows: never[] = [];
const BATAS_KENDAL: [[number, number], [number, number]] = [[109.913, -7.215], [110.377, -6.719]];
const DESA = "/wilayah-data/desa.geojson";
const ID_BANTU = "rs-peta-bantu";
/** Zum minimum sebelum model 3D Atlas (landmark, pohon, kanopi; ±1 MB) diunduh. Pada zum seluruh Kabupaten modelnya hampir tak terlihat. */
export const ZUM_MODEL_3D = 11.5;
const BANTU_PETA = "Peta interaktif desa Kendal. Pilih desa lewat kotak pencarian desa atau tabel desa di bawah peta; panah menggeser peta, tanda plus dan minus memperbesar atau memperkecil.";

/** Teks antarmuka bawaan pustaka peta (Inggris) diganti bahasa Indonesia. */
const TEKS_PETA: Record<string, string> = {
  "Map.Title": "Peta interaktif desa Kendal",
  "NavigationControl.ZoomIn": "Perbesar peta",
  "NavigationControl.ZoomOut": "Perkecil peta",
  "NavigationControl.ResetBearing": "Seret untuk memutar peta, klik untuk menyetel arah utara",
  "AttributionControl.ToggleAttribution": "Tampilkan atribusi peta",
  "AttributionControl.MapFeedback": "Umpan balik peta",
  "FullscreenControl.Enter": "Layar penuh",
  "FullscreenControl.Exit": "Keluar dari layar penuh",
  "GeolocateControl.FindMyLocation": "Cari lokasi saya",
  "GeolocateControl.LocationNotAvailable": "Lokasi tidak tersedia",
  "LogoControl.Title": "Logo MapLibre",
  "Marker.Title": "Penanda peta",
  "Popup.Close": "Tutup jendela",
  "ScaleControl.Meters": "m", "ScaleControl.Kilometers": "km",
  "TerrainControl.Enable": "Aktifkan medan", "TerrainControl.Disable": "Matikan medan",
  "CooperativeGesturesHandler.WindowsHelpText": "Gunakan Ctrl + gulir untuk memperbesar peta",
  "CooperativeGesturesHandler.MacHelpText": "Gunakan ⌘ + gulir untuk memperbesar peta",
  "CooperativeGesturesHandler.MobileHelpText": "Gunakan dua jari untuk menggeser peta",
};

/** Pintu unduhan model 3D: tertutup sampai pengguna memperbesar peta; permintaan yang tertahan dibatalkan bila sumbernya dibatalkan. */
let gerbangTerbuka = false;
let bukaGerbang: () => void = () => undefined;
const gerbang = new Promise<void>(ok => { bukaGerbang = () => { gerbangTerbuka = true; ok(); }; });
function tahan(sinyal?: AbortSignal | null): Promise<void> {
  if (gerbangTerbuka) return Promise.resolve();
  return new Promise<void>((ok, gagal) => {
    const batal = () => gagal(new DOMException("Dibatalkan", "AbortError"));
    if (sinyal?.aborted) { batal(); return; }
    sinyal?.addEventListener("abort", batal, { once: true });
    void gerbang.then(() => { sinyal?.removeEventListener("abort", batal); ok(); });
  });
}

/**
 * WilayahMap (peta) dan PetaSimulasi (klik desa) sama-sama membutuhkan desa.geojson. Di sini permintaan ke berkas itu
 * dipakai bersama: satu unduhan per sesi halaman, setiap pemanggil menerima salinan Response sendiri.
 * Dipasang saat modul dimuat (sebelum efek anak berjalan); hanya menyentuh URL desa.geojson dan aman dipasang berulang.
 */
function bagiUnduhanDesa() {
  if (typeof window === "undefined") return;
  const w = window as unknown as { __rsDesaBersama?: boolean };
  if (w.__rsDesaBersama) return;
  w.__rsDesaBersama = true;
  const asli = window.fetch.bind(window);
  let bersama: Promise<Response> | undefined;
  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (/\/wilayah-data\/atlas\/.+\.(glb|bin)(\?|$)/.test(url)) return tahan(init?.signal ?? (input instanceof Request ? input.signal : null)).then(() => asli(input, init));
    if (!/\/wilayah-data\/desa\.geojson(\?|$)/.test(url) || (init?.method && init.method !== "GET")) return asli(input, init);
    if (!bersama) {
      bersama = asli(DESA);
      bersama.then(r => { if (!r.ok) bersama = undefined; }, () => { bersama = undefined; });
    }
    return bersama.then(r => r.clone());
  };
}
bagiUnduhanDesa();

/** Peta 3D desa dengan isian warna kesenjangan, titik fasilitas keluarga aktif, proyek terpasang, dan draf. */
export function PetaSimulasi(p: PetaProps) {
  const ref = useRef(p);
  useEffect(() => { ref.current = p; });
  const [map, setMap] = useState<MapLibreMap | null>(null);
  const [batas, setBatas] = useState<ReturnType<typeof indexBoundaries>>([]);
  useEffect(() => {
    const kontrol = new AbortController();
    fetch(DESA, { signal: kontrol.signal }).then(async r => {
      if (r.ok) setBatas(indexBoundaries(await r.json() as Boundaries));
    }).catch(() => undefined);
    return () => kontrol.abort();
  }, []);
  // Teks antarmuka peta berbahasa Indonesia. Komponen peta bersama tidak menerima opsi `locale`, jadi tombol yang sudah terpasang
  // diperbarui langsung dan kamus bahasa peta diganti agar kontrol yang dibuat kemudian ikut berbahasa Indonesia.
  // Deskripsi kanvas diganti teks yang akurat (teks bawaan komponen bersama menyebut kolom koordinat yang tidak ada di sini).
  useEffect(() => {
    if (!map) return;
    const m = map as unknown as { _locale?: Record<string, string> };
    if (m._locale) Object.assign(m._locale, TEKS_PETA);
    const wadah = map.getContainer();
    const t = (sel: string, teks: string) => wadah.querySelectorAll(sel).forEach(e => { e.setAttribute("aria-label", teks); if (e.hasAttribute("title")) e.setAttribute("title", teks); });
    t(".maplibregl-ctrl-zoom-in", TEKS_PETA["NavigationControl.ZoomIn"]);
    t(".maplibregl-ctrl-zoom-out", TEKS_PETA["NavigationControl.ZoomOut"]);
    t(".maplibregl-ctrl-compass", TEKS_PETA["NavigationControl.ResetBearing"]);
    const kanvas = map.getCanvas();
    kanvas.setAttribute("aria-label", TEKS_PETA["Map.Title"]);
    kanvas.setAttribute("aria-describedby", ID_BANTU);
    wadah.parentElement?.setAttribute("aria-describedby", ID_BANTU);
  }, [map]);

  // Model 3D Atlas baru diunduh setelah pengguna memperbesar peta (atau memilih desa, yang memperbesar peta ke zum 12,4).
  useEffect(() => {
    if (!map) return;
    const cek = () => { if (map.getZoom() >= ZUM_MODEL_3D) { bukaGerbang(); map.off("zoom", cek); } };
    cek();
    map.on("zoom", cek);
    return () => { map.off("zoom", cek); };
  }, [map]);

  // Pegangan uji e2e (hanya pengembangan): memungkinkan uji memproyeksikan koordinat fasilitas ke piksel layar.
  useEffect(() => {
    if (!map || process.env.NODE_ENV === "production") return;
    (window as unknown as { __rsPeta?: MapLibreMap }).__rsPeta = map;
    return () => { delete (window as unknown as { __rsPeta?: MapLibreMap }).__rsPeta; };
  }, [map]);

  // Ukuran wadah berubah (panel ditutup/dibuka, tinggi panggung, pita petunjuk): ubah ukuran kanvas, dan selama pengguna belum
  // menggeser peta atau memilih desa, bingkai ulang seluruh Kendal agar tepi peta tidak terpotong.
  useEffect(() => {
    if (!map || typeof ResizeObserver === "undefined") return;
    let bebas = true, raf = 0;
    const sentuh = (e: { originalEvent?: unknown }) => { if (e.originalEvent) bebas = false; };
    map.on("movestart", sentuh);
    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        map.resize();
        if (bebas && !ref.current.focus) map.fitBounds(BATAS_KENDAL, { padding: 38, duration: 0 });
      });
    });
    ro.observe(map.getContainer());
    return () => { cancelAnimationFrame(raf); ro.disconnect(); map.off("movestart", sentuh); };
  }, [map]);

  // Id fitur MapLibre tidak dapat dipakai untuk desa (id bertitik terbaca sebagai angka), jadi klik diselesaikan sendiri:
  // titik fasilitas terdekat dalam 14 piksel, selain itu poligon desa yang memuat titik klik.
  const onKlik = useCallback((titik: [number, number]) => {
    const cur = ref.current;
    if (cur.menempatkan) { cur.onTitik(titik[0], titik[1]); return; }
    if (map) {
      const klik = map.project(titik);
      let terbaik: { id: string; d: number } | null = null;
      const tampil = new Set(cur.keluargaTampil);
      for (const f of cur.fasilitas) {
        if (!tampil.has(f.family)) continue;
        const q = map.project([f.lon, f.lat]);
        const d = Math.hypot(q.x - klik.x, q.y - klik.y);
        if (d <= 14 && (!terbaik || d < terbaik.d)) terbaik = { id: f.id, d };
      }
      if (terbaik) { cur.onFasilitas(terbaik.id); return; }
    }
    const desa = pointDistribution(titik, batas).villages[0]?.id;
    if (desa) cur.onZona(desa);
  }, [map, batas]);

  // Sorotan desa terpilih: kontur putih bersarung gelap, digambar sendiri karena pencocokan id fitur pustaka peta gagal untuk id desa bertitik.
  useEffect(() => {
    if (!map) return;
    const pilih = p.zonaTerpilih ? batas.find(b => b.id === p.zonaTerpilih) : undefined;
    const data = { type: "FeatureCollection" as const, features: pilih ? [{ type: "Feature" as const, properties: {}, geometry: { type: "MultiPolygon" as const, coordinates: pilih.polygons } }] : [] };
    const pasang = () => {
      try {
        const src = map.getSource("rs-pilih") as { setData?: (d: unknown) => void } | undefined;
        if (src?.setData) { src.setData(data); return; }
        map.addSource("rs-pilih", { type: "geojson", data });
        map.addLayer({ id: "rs-pilih-sarung", type: "line", source: "rs-pilih", paint: { "line-color": "#0b1f1a", "line-width": 7, "line-opacity": .85 }, layout: { "line-join": "round" } });
        map.addLayer({ id: "rs-pilih-garis", type: "line", source: "rs-pilih", paint: { "line-color": "#ffffff", "line-width": 3.5 }, layout: { "line-join": "round" } });
      } catch { /* gaya peta belum siap; dicoba lagi pada styledata */ }
    };
    pasang();
    map.on("styledata", pasang);
    return () => { map.off("styledata", pasang); };
  }, [map, batas, p.zonaTerpilih]);

  const overlay = useMemo<FeatureCollection<Point>>(() => {
    const tampil = new Set(p.keluargaTampil);
    const fitur = p.fasilitas.filter(f => tampil.has(f.family)).map(f => ({
      type: "Feature" as const, id: f.id, geometry: { type: "Point" as const, coordinates: [f.lon, f.lat] },
      properties: { featureId: f.id, name: f.nama, color: FAMILY_COLOR[f.family], selected: f.id === p.fasilitasTerpilih },
    }));
    const rencana = p.proyek.filter(x => x.jenis !== "logistik" && tampil.has(x.family) && x.lon !== undefined && x.lat !== undefined).map(x => ({
      type: "Feature" as const, id: `proyek:${x.id}`, geometry: { type: "Point" as const, coordinates: [x.lon as number, x.lat as number] },
      properties: { featureId: `proyek:${x.id}`, name: x.nama, color: "#ffd24a", selected: false },
    }));
    const draf = p.draft && p.draft.lon !== undefined && p.draft.lat !== undefined ? [{
      type: "Feature" as const, id: "draf", geometry: { type: "Point" as const, coordinates: [p.draft.lon, p.draft.lat] },
      properties: { featureId: "draf", name: "Draf proyek", color: "#ffffff", selected: true },
    }] : [];
    return { type: "FeatureCollection", features: [...fitur, ...rencana, ...draf] };
  }, [p.fasilitas, p.keluargaTampil, p.proyek, p.draft, p.fasilitasTerpilih]);

  // Ukuran titik mengikuti zum: kecil saat seluruh Kabupaten (840 titik tetap terbaca), besar saat didekati; titik terpilih lebih besar.
  useEffect(() => {
    if (!map) return;
    const pasang = () => {
      if (!map.getLayer("kendal-object-point")) return;
      map.setPaintProperty("kendal-object-point", "circle-radius", ["interpolate", ["linear"], ["zoom"],
        8, ["case", ["boolean", ["get", "selected"], false], 5, 2], 11, ["case", ["boolean", ["get", "selected"], false], 7, 3.4], 14, ["case", ["boolean", ["get", "selected"], false], 10, 6]]);
      map.setPaintProperty("kendal-object-point", "circle-stroke-width", ["case", ["boolean", ["get", "selected"], false], 2.5, 1]);
      map.setPaintProperty("kendal-object-point", "circle-stroke-color", ["case", ["boolean", ["get", "selected"], false], "#ffffff", "#0b1f1a"]);
    };
    pasang();
    map.on("styledata", pasang);
    return () => { map.off("styledata", pasang); };
  }, [map]);

  // Lapisan perubahan (pola bagi pembaca yang tak membedakan merah-hijau) dan halo zona pengaruh, di bawah titik dan garis objek.
  const poligon = useMemo(() => new Map(batas.map(b => [b.id, b.polygons])), [batas]);
  useEffect(() => {
    if (!map) return;
    const ubah = p.selisihZona;
    const fitur = (ids: [string, Record<string, unknown>][]) => ({ type: "FeatureCollection" as const, features: ids.flatMap(([id, props]) => {
      const g = poligon.get(id);
      return g ? [{ type: "Feature" as const, properties: props, geometry: { type: "MultiPolygon" as const, coordinates: g } }] : [];
    }) });
    const dataUbah = fitur(ubah ? Object.entries(ubah).filter(([, v]) => v !== null && Math.abs(v as number) >= 0.05).map(([id, v]) => [id, { arah: (v as number) > 0 ? "naik" : "turun" }]) : []);
    const dataHalo = fitur((p.halo ?? []).filter(h => h.bobot > 0).map(h => [h.zoneId, { bobot: Math.min(1, h.bobot) }]));
    const dataSorot = fitur((p.sorot ?? []).map(id => [id, {}]));
    // Jumlah desa yang benar-benar digambar (pola perubahan, zona pengaruh, dan garis tepi desa berubah); dibaca oleh uji untuk mencocokkan angka di pita dan legenda.
    const wadah = map.getContainer();
    wadah.dataset.ubahDesa = String(dataUbah.features.length);
    wadah.dataset.haloDesa = String(dataHalo.features.length);
    wadah.dataset.sorotDesa = String(dataSorot.features.length);
    const pola =(nama: string, gambar: (c: CanvasRenderingContext2D) => void) => {
      if (map.hasImage(nama)) return;
      const k = document.createElement("canvas"); k.width = k.height = 14;
      const c = k.getContext("2d"); if (!c) return;
      gambar(c);
      map.addImage(nama, c.getImageData(0, 0, 14, 14));
    };
    const pasang = () => {
      try {
        pola("rs-pola-naik", c => { c.strokeStyle = "rgba(255,255,255,.9)"; c.lineWidth = 2.2; c.beginPath(); c.moveTo(-2, 16); c.lineTo(16, -2); c.moveTo(-2, 9); c.lineTo(9, -2); c.moveTo(5, 16); c.lineTo(16, 5); c.stroke(); });
        pola("rs-pola-turun", c => { c.fillStyle = "rgba(20,10,10,.85)"; for (const [x, y] of [[3, 3], [10, 3], [3, 10], [10, 10]]) { c.beginPath(); c.arc(x, y, 1.7, 0, 7); c.fill(); } });
        const sebelum = map.getLayer("kendal-object-fill") ? "kendal-object-fill" : undefined;
        for (const [id, data] of [["rs-delta", dataUbah], ["rs-halo", dataHalo], ["rs-sorot", dataSorot]] as const) {
          const src = map.getSource(id) as { setData?: (d: unknown) => void } | undefined;
          if (src?.setData) src.setData(data); else map.addSource(id, { type: "geojson", data });
        }
        if (!map.getLayer("rs-delta-naik")) {
          map.addLayer({ id: "rs-delta-naik", type: "fill", source: "rs-delta", filter: ["==", ["get", "arah"], "naik"], paint: { "fill-pattern": "rs-pola-naik" } }, sebelum);
          map.addLayer({ id: "rs-delta-turun", type: "fill", source: "rs-delta", filter: ["==", ["get", "arah"], "turun"], paint: { "fill-pattern": "rs-pola-turun" } }, sebelum);
          map.addLayer({ id: "rs-halo-isi", type: "fill", source: "rs-halo", paint: { "fill-color": "#ffc94d", "fill-opacity": ["*", ["get", "bobot"], .42] } }, sebelum);
          map.addLayer({ id: "rs-halo-garis", type: "line", source: "rs-halo", paint: { "line-color": "#ffc94d", "line-width": ["+", 1, ["*", ["get", "bobot"], 3.5]], "line-dasharray": [2, 1.4] } }, sebelum);
        }
        if (!map.getLayer("rs-sorot-garis")) map.addLayer({ id: "rs-sorot-garis", type: "line", source: "rs-sorot", paint: { "line-color": "#ffffff", "line-width": 2.2, "line-opacity": 0.95 } }, sebelum);
      } catch { /* gaya peta belum siap; dicoba lagi pada styledata */ }
    };
    pasang();
    map.on("styledata", pasang);
    return () => { map.off("styledata", pasang); };
  }, [map, poligon, p.selisihZona, p.halo, p.sorot]);

  // Penanda proyek yang baru dipasang: cincin berdenyut (dimatikan oleh prefers-reduced-motion lewat CSS) dan label nama, hilang sendiri setelah 10 detik.
  const baru = p.penandaBaru;
  useEffect(() => {
    if (!map || !baru) return;
    const el = document.createElement("div");
    el.className = "rs-penanda-baru";
    el.setAttribute("aria-hidden", "true");
    el.innerHTML = '<span class="rs-cincin"></span><span class="rs-titik-baru"></span><span class="rs-label-baru"></span>';
    (el.querySelector(".rs-label-baru") as HTMLElement).textContent = baru.nama;
    const m = new maplibregl.Marker({ element: el, anchor: "center" }).setLngLat([baru.lon, baru.lat]).addTo(map);
    const t = setTimeout(() => m.remove(), 10000);
    return () => { clearTimeout(t); m.remove(); };
  }, [map, baru?.key]); // eslint-disable-line react-hooks/exhaustive-deps

  const tetap = p.titikTetap;
  useEffect(() => {
    if (!map || !tetap?.length) return;
    const ms = tetap.map(t => {
      const el = document.createElement("div");
      el.className = "rs-tetap"; el.setAttribute("role", "img"); el.setAttribute("aria-label", t.nama);
      el.innerHTML = '<span class="rs-tetap-ikon"></span><span class="rs-tetap-label"></span>';
      (el.querySelector(".rs-tetap-label") as HTMLElement).textContent = t.nama;
      return new maplibregl.Marker({ element: el, anchor: "center" }).setLngLat([t.lon, t.lat]).addTo(map);
    });
    return () => ms.forEach(m => m.remove());
  }, [map, tetap]);

  // Proyek berbasis templat: penanda berikon dan label, serta garis koridor untuk ruas jaringan.
  const umum = p.proyekUmum;
  useEffect(() => {
    if (!map || !umum?.length) return;
    const ms = umum.map(u => {
      const el = document.createElement("div");
      el.className = "rs-umum"; el.setAttribute("role", "img"); el.setAttribute("aria-label", `Proyek: ${u.nama}`);
      el.innerHTML = '<span class="rs-umum-ikon"></span><span class="rs-umum-label"></span>';
      (el.querySelector(".rs-umum-ikon") as HTMLElement).textContent = GLIF_IKON[u.ikon ?? ""] ?? "●";
      (el.querySelector(".rs-umum-label") as HTMLElement).textContent = u.nama;
      return new maplibregl.Marker({ element: el, anchor: "center" }).setLngLat([u.lon, u.lat]).addTo(map);
    });
    return () => ms.forEach(m => m.remove());
  }, [map, umum]);
  const koridor = useMemo(() => ({ type: "FeatureCollection" as const, features: [...(umum ?? []), ...((p.usulan ?? []).filter(u => u.terpilih))].flatMap(u => u.lon2 !== undefined && u.lat2 !== undefined
    ? [{ type: "Feature" as const, properties: { usulan: "terpilih" in u }, geometry: { type: "LineString" as const, coordinates: [[u.lon, u.lat], [u.lon2, u.lat2]] } }] : []) }), [umum, p.usulan]);
  useEffect(() => {
    if (!map) return;
    const pasang = () => {
      try {
        const src = map.getSource("rs-koridor") as { setData?: (d: unknown) => void } | undefined;
        if (src?.setData) src.setData(koridor); else map.addSource("rs-koridor", { type: "geojson", data: koridor });
        if (!map.getLayer("rs-koridor-pinggir")) {
          map.addLayer({ id: "rs-koridor-pinggir", type: "line", source: "rs-koridor", paint: { "line-color": "#0b1f1a", "line-width": 8 } });
          map.addLayer({ id: "rs-koridor-garis", type: "line", source: "rs-koridor", filter: ["!", ["get", "usulan"]], paint: { "line-color": "#ffd24a", "line-width": 4 } });
          map.addLayer({ id: "rs-koridor-usulan", type: "line", source: "rs-koridor", filter: ["get", "usulan"], paint: { "line-color": "#ffd24a", "line-width": 4, "line-dasharray": [2, 1.5] } });
        }
      } catch { /* gaya belum siap */ }
    };
    pasang(); map.on("styledata", pasang);
    return () => { map.off("styledata", pasang); };
  }, [map, koridor]);

  // Usulan sistem: penanda tombol (dapat dicapai keyboard) berbingkai putus-putus.
  const usulan = p.usulan;
  useEffect(() => {
    if (!map || !usulan?.length) return;
    const ms = usulan.map(u => {
      const b = document.createElement("button");
      b.type = "button"; b.className = "rs-usulan";
      b.setAttribute("aria-label", `Usulan sistem: ${u.nama}. Buka detail usulan`);
      b.title = `Usulan: ${u.nama}`;
      b.textContent = GLIF_IKON[u.ikon ?? ""] ?? "?";
      if (u.terpilih) b.setAttribute("aria-current", "true");
      b.addEventListener("click", e => { e.stopPropagation(); ref.current.onUsulan?.(u.id); });
      return new maplibregl.Marker({ element: b, anchor: "center" }).setLngLat([u.lon, u.lat]).addTo(map);
    });
    return () => ms.forEach(m => m.remove());
  }, [map, usulan]);

  return <><WilayahMap level="desa" rows={emptyRows} dimension="social" chosen={p.zonaTerpilih ?? ""} onSelect={() => undefined} condition atlasBuildings
    overlay={overlay} onMap={setMap} focus={p.focus} regionColors={p.warnaZona} onPoint={onKlik} />
    <span id={ID_BANTU} className="rs-sr" data-titik={overlay.features.length}>{BANTU_PETA}</span></>;
}
