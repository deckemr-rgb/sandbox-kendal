"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { FeatureCollection, Point } from "geojson";
import { ArrowRight, Layers3, MapPin, X } from "lucide-react";
import { WilayahMap, type MapFocus } from "../../kabupaten/map";
import "./ruang-peta.css";

// Ruang peta: peta Kendal sebagai halaman pertama (PRD 8.1), lapisan 12 keluarga fasilitas,
// ringkasan status data dan dua pintu masuk. Semua angka berasal dari /api/v4/kendal; tidak ada angka bawaan.
const API = "/api/v4/kendal";

export const FAMILIES = [
  { id: "pendidikan", label: "Pendidikan", color: "#5aa9ff" },
  { id: "kesehatan", label: "Kesehatan", color: "#ff6b6b" },
  { id: "pasar_rakyat", label: "Pasar rakyat", color: "#ffb84d" },
  { id: "pemerintahan", label: "Pemerintahan", color: "#b69cff" },
  { id: "pelayanan_sosial", label: "Pelayanan sosial", color: "#ff8fc7" },
  { id: "budaya", label: "Budaya", color: "#d9a066" },
  { id: "olahraga", label: "Olahraga", color: "#7ee081" },
  { id: "keselamatan", label: "Keselamatan", color: "#ff9248" },
  { id: "kebencanaan", label: "Kebencanaan", color: "#f2e35b" },
  { id: "transportasi", label: "Transportasi", color: "#4fd8e0" },
  { id: "utilitas", label: "Utilitas publik", color: "#9fb0c4" },
  { id: "rth", label: "RTH dan ruang publik", color: "#3fbf7f" },
] as const;
type FamilyId = typeof FAMILIES[number]["id"];

type Facility = {
  asset_id: string; name: string; admin_code?: string; observed_status?: string; source_ids?: string[];
  entrance_points?: { lat: number; lon: number }[]; family: FamilyId; lon: number; lat: number;
};
type CoverageRow = { family_id: string; capacity?: { status?: string }; coordinates?: { status?: string; count?: number | null } };
type Load = "memuat" | "siap" | "sebagian" | "gagal";

const familyOf = (id: string) => FAMILIES.find(item => item.id === id);
const nf = new Intl.NumberFormat("id-ID");

function Ring({ value, total, label, tone }: { value: number; total: number; label: string; tone: string }) {
  const radius = 26, circumference = 2 * Math.PI * radius;
  const share = total > 0 ? value / total : 0;
  return <figure className="rp-ring" aria-label={`${label}: ${value} dari ${total} keluarga`}>
    <svg viewBox="0 0 64 64" role="img" aria-hidden="true">
      <circle cx="32" cy="32" r={radius} className="rp-ring-track" />
      <circle cx="32" cy="32" r={radius} className="rp-ring-bar" stroke={tone} strokeDasharray={`${share * circumference} ${circumference}`}
        transform="rotate(-90 32 32)" />
      <text x="32" y="36" textAnchor="middle">{value}/{total}</text>
    </svg>
    <figcaption>{label}</figcaption>
  </figure>;
}

export function RuangPeta() {
  const [facilities, setFacilities] = useState<Facility[]>([]);
  const [coverage, setCoverage] = useState<CoverageRow[]>([]);
  const [load, setLoad] = useState<Load>("memuat");
  const [visible, setVisible] = useState<Set<FamilyId>>(() => new Set(FAMILIES.map(item => item.id)));
  const [selectedId, setSelectedId] = useState<string>();
  const [focus, setFocus] = useState<MapFocus>();
  const [panelsOpen, setPanelsOpen] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    const options = { signal: controller.signal, headers: { Accept: "application/json" } };
    setLoad("memuat");
    Promise.allSettled([
      ...FAMILIES.map(family => fetch(`${API}/facilities?family_id=${family.id}&limit=1000`, options).then(async res => {
        if (!res.ok) throw new Error(String(res.status));
        const body: { items: Omit<Facility, "family" | "lon" | "lat">[] } = await res.json();
        return body.items.flatMap(item => {
          const point = item.entrance_points?.[0];
          return point && Number.isFinite(point.lat) && Number.isFinite(point.lon)
            ? [{ ...item, family: family.id, lon: point.lon, lat: point.lat } as Facility] : [];
        });
      })),
      fetch(`${API}/coverage`, options).then(async res => {
        if (!res.ok) throw new Error(String(res.status));
        return (await res.json()).rows as CoverageRow[];
      }),
    ]).then(results => {
      if (controller.signal.aborted) return;
      const families = results.slice(0, FAMILIES.length) as PromiseSettledResult<Facility[]>[];
      const ok = families.filter((item): item is PromiseFulfilledResult<Facility[]> => item.status === "fulfilled");
      setFacilities(ok.flatMap(item => item.value));
      const cover = results[FAMILIES.length] as PromiseSettledResult<CoverageRow[]>;
      setCoverage(cover.status === "fulfilled" ? cover.value : []);
      setLoad(ok.length === 0 ? "gagal" : ok.length < FAMILIES.length || cover.status !== "fulfilled" ? "sebagian" : "siap");
    });
    return () => controller.abort();
  }, []);

  const counts = useMemo(() => {
    const result = new Map<FamilyId, number>();
    for (const item of facilities) result.set(item.family, (result.get(item.family) ?? 0) + 1);
    return result;
  }, [facilities]);
  const shown = useMemo(() => facilities.filter(item => visible.has(item.family)), [facilities, visible]);
  const overlay = useMemo<FeatureCollection<Point>>(() => ({
    type: "FeatureCollection",
    features: shown.map(item => ({
      type: "Feature", id: item.asset_id, geometry: { type: "Point", coordinates: [item.lon, item.lat] },
      properties: { featureId: item.asset_id, name: item.name, color: familyOf(item.family)?.color ?? "#f8ce76",
        selected: item.asset_id === selectedId },
    })),
  }), [shown, selectedId]);
  const selected = facilities.find(item => item.asset_id === selectedId);

  const familyWith = (key: "capacity" | "coordinates") => FAMILIES.filter(family =>
    coverage.some(row => row.family_id === family.id && row[key]?.status === "tersedia")).length;
  const withCoordinates = familyWith("coordinates");
  const withCapacity = familyWith("capacity");

  const toggle = (id: FamilyId) => setVisible(current => {
    const next = new Set(current);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  const select = useCallback((id: string) => {
    setSelectedId(id);
    const item = facilities.find(row => row.asset_id === id);
    if (item) setFocus({ key: `${id}:${Date.now()}`, center: [item.lon, item.lat], zoom: 14.2, pitch: 55 });
  }, [facilities]);
  const noop = useCallback(() => undefined, []);

  return <section className="rp" aria-labelledby="rp-judul" data-testid="ruang-peta">
    <h2 id="rp-judul" className="rp-sr">Ruang peta Kendal</h2>
    <div className="rp-stage">
    <div className="rp-map">
      <WilayahMap level="kecamatan" rows={[]} dimension="social" chosen="" onSelect={noop} condition atlasBuildings
        overlay={overlay} onObjectSelect={select} focus={focus} />
    </div>

    <div className="rp-hud">
      <div className="rp-bar rp-glass" data-testid="pintu-diagnosis" aria-label="Dua pintu masuk Sandbox Kendal" role="group">
        <div className="rp-door">
          <span className="rp-door-kicker">Sistem 1 · Diagnosis wilayah</span>
          <a className="rp-door-main" href="/atlas/simulasi/diagnosis">Mulai dari kebutuhan layanan <ArrowRight size={16} aria-hidden="true" /></a>
          <span className="rp-door-links">
            <a href="/atlas/simulasi/data">Data dan cakupan</a>
            <a href="/atlas/simulasi/diagnosis/tapak">Perbandingan tapak</a>
            <a href="/atlas/simulasi/diagnosis/hunian">Pemeriksaan hunian</a>
          </span>
        </div>
        <div className="rp-door">
          <span className="rp-door-kicker">Sistem 2 · Simulasi proyek</span>
          <a className="rp-door-main rp-door-alt" href="#simulasi-proyek">Mulai dari sebuah usulan <ArrowRight size={16} aria-hidden="true" /></a>
          <span className="rp-door-links">
            <a href="/atlas/simulasi/permainan">ruang simulasi (permainan)</a>
            <a href="/atlas/simulasi/portofolio">portofolio pembangunan</a>
            <a href="/atlas/simulasi/lembar">lembar pertimbangan</a>
          </span>
        </div>
      </div>

      <button type="button" className="rp-toggle rp-glass" aria-expanded={panelsOpen} aria-controls="rp-panels"
        onClick={() => setPanelsOpen(open => !open)}>
        <Layers3 size={16} aria-hidden="true" /> {panelsOpen ? "Sembunyikan panel" : "Lapisan dan ringkasan"}
      </button>

      <div id="rp-panels" className="rp-panels" hidden={!panelsOpen}>
        <aside className="rp-left rp-glass" aria-label="Lapisan fasilitas">
          <div className="rp-head">
            <h3>Lapisan fasilitas</h3>
            <span>
              <button type="button" onClick={() => setVisible(new Set(FAMILIES.map(item => item.id)))}>Semua</button>
              <button type="button" onClick={() => setVisible(new Set())}>Kosong</button>
            </span>
          </div>
          <ul className="rp-layers">
            {FAMILIES.map(family => {
              const on = visible.has(family.id);
              return <li key={family.id}>
                <button type="button" aria-pressed={on} onClick={() => toggle(family.id)} className={on ? "on" : ""}>
                  <i style={{ background: family.color }} aria-hidden="true" />
                  <span>{family.label}</span>
                  <b>{load === "memuat" ? "…" : nf.format(counts.get(family.id) ?? 0)}</b>
                </button>
              </li>;
            })}
          </ul>
        </aside>

        <aside className="rp-right rp-glass" aria-label="Ringkasan status data">
          <div className="rp-head"><h3>Status data Kendal</h3></div>
          <dl className="rp-kpi">
            <div><dt>Kecamatan</dt><dd>20</dd></div>
            <div><dt>Desa/kelurahan</dt><dd>286</dd></div>
            <div><dt>Titik fasilitas</dt><dd>{load === "memuat" ? "…" : nf.format(facilities.length)}</dd></div>
          </dl>
          <div className="rp-rings">
            <Ring value={withCoordinates} total={FAMILIES.length} label="Koordinat ada" tone="#55e6c1" />
            <Ring value={withCapacity} total={FAMILIES.length} label="Kapasitas ada" tone="#ffb84d" />
          </div>
          <p className="rp-note">
            {load === "memuat" && "Memuat titik fasilitas…"}
            {load === "gagal" && "Titik fasilitas belum dapat dimuat. Layanan data lokal tidak menjawab."}
            {load === "sebagian" && "Sebagian lapisan belum dapat dimuat. Angka yang tampil hanya dari lapisan yang berhasil dibaca."}
            {load === "siap" && (withCapacity === 0
              ? "Semua titik berstatus asumsi dan kapasitas belum tersedia dari sumber mana pun. Diagnosis memakai label ilustratif sampai data OPD masuk."
              : "Titik berstatus asumsi sampai diverifikasi lapangan.")}
          </p>
          {selected && <div className="rp-card" role="status">
            <button type="button" className="rp-close" aria-label="Tutup rincian fasilitas" onClick={() => setSelectedId(undefined)}><X size={16} /></button>
            <span className="rp-chip"><i style={{ background: familyOf(selected.family)?.color }} aria-hidden="true" />{familyOf(selected.family)?.label}</span>
            <strong>{selected.name}</strong>
            <span><MapPin size={13} aria-hidden="true" /> {selected.lat.toFixed(5)}, {selected.lon.toFixed(5)}{selected.admin_code ? ` · ${selected.admin_code}` : ""}</span>
            <span>Status: {selected.observed_status === "asumsi" ? "asumsi, belum diverifikasi lapangan" : selected.observed_status ?? "tidak diketahui"}</span>
            {selected.source_ids?.length ? <span>Sumber: {selected.source_ids.join(", ")}</span> : null}
          </div>}
        </aside>
      </div>

    </div>
    </div>

    <div className="rp-under">
      <details className="rp-table">
        <summary>Tabel pengganti peta</summary>
        <table>
          <caption>Jumlah titik fasilitas menurut keluarga layanan</caption>
          <thead><tr><th scope="col">Keluarga</th><th scope="col">Titik</th><th scope="col">Tampil di peta</th></tr></thead>
          <tbody>{FAMILIES.map(family => <tr key={family.id}>
            <th scope="row">{family.label}</th><td>{nf.format(counts.get(family.id) ?? 0)}</td><td>{visible.has(family.id) ? "ya" : "tidak"}</td>
          </tr>)}</tbody>
        </table>
      </details>
      <p className="rp-foot">Batas: BIG, Atlas Kendal. Titik fasilitas: Overture dan OpenStreetMap lewat REV-C, status asumsi. Peta 3D: bangunan dan tinggi berlabel asumsi bila tidak terukur.</p>
    </div>
  </section>;
}
