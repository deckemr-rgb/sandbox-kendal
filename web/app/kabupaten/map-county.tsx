"use client";

import { useEffect, useMemo, useState } from "react";
import type { FeatureCollection } from "geojson";
import { countyExtent, geometryExtent, normalizedName, type Extent,
  type FeaturePage, type MapSnapshot, type SpatialFeature } from "../wilayah-data/map-revc-contract";
import { WilayahMap, type MapFocus, type MapViewport } from "./map";
import type { District, Geography } from "./projection";
import "./map-revc.css";

const emptyRows: District[] = [];
const number = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 2 });
const palette: Record<string, string> = {
  road: "#f1c36f", building: "#c8a3ef", poi: "#f5d97b", shop: "#e8aeec",
  school: "#93d8b1", health: "#ffb39c", market: "#f1bb73", drainage: "#7cc4ff",
};
const coverColors: Record<string, string> = {
  "10":"#619d65", "20":"#9cad72", "30":"#b9cb77", "40":"#cfb167", "50":"#d08a80",
  "60":"#c0a18c", "80":"#489ed1", "90":"#88bbaa", "95":"#4ca98e",
};

export type CountySpatialMapProps = {
  className?: string;
  onFeatureSelect?: (feature: SpatialFeature) => void;
  onRegionSelect?: (id: string) => void;
  onViewport?: (viewport: MapViewport) => void;
  focus?: MapFocus;
  site?: [number, number];
};

type Match = {query: string; result?: FeaturePage; failed?: boolean};
type NamedRegion = District & {districtId?: string};

function countyOverlay(features: SpatialFeature[], selected?: SpatialFeature): FeatureCollection {
  const rows = selected && !features.some(row => row.id === selected.id) ? [...features, selected] : features;
  return {type: "FeatureCollection", features: rows.map(feature => ({
    ...feature, properties: {...feature.properties, featureId: feature.id, selected: feature.id === selected?.id,
      color: feature.id === selected?.id ? "#ffffff" : feature.properties.layer === "land-cover" ?
        coverColors[feature.properties.category] ?? "#76958e" : palette[feature.properties.layer] ?? "#f3d781",
      heightM: feature.properties.heightM ?? 0},
  }))};
}

function read<T>(url: string, signal: AbortSignal): Promise<T> {
  return fetch(url, {signal}).then(response => {
    if (!response.ok) throw new Error("Lapisan lokal sedang tidak tersedia.");
    return response.json() as Promise<T>;
  });
}

export function CountySpatialMap({className, onFeatureSelect, onRegionSelect, onViewport, focus: externalFocus, site}: CountySpatialMapProps = {}) {
  const [geo, setGeo] = useState<Geography>();
  const [snapshot, setSnapshot] = useState<MapSnapshot>();
  const [connection, setConnection] = useState(false);
  const [activeLayers, setActiveLayers] = useState(["road", "school", "health", "market"]);
  const [showImagery, setShowImagery] = useState(false);
  const [showAtlasBuildings, setShowAtlasBuildings] = useState(true);
  const [extent, setExtent] = useState<Extent>(countyExtent);
  const [level, setLevel] = useState<"kecamatan" | "desa">("kecamatan");
  const [district, setDistrict] = useState("");
  const [village, setVillage] = useState("");
  const [query, setQuery] = useState("");
  const [offset, setOffset] = useState(0);
  const [matches, setMatches] = useState<Match>();
  const [selected, setSelected] = useState<SpatialFeature>();
  const [focus, setFocus] = useState<MapFocus>();
  useEffect(() => { if (externalFocus) setFocus(externalFocus); }, [externalFocus]);
  const [lookup, setLookup] = useState<{id: string; token: number}>();
  const index = useMemo(() => new Map([...(geo?.kecamatan ?? []), ...(geo?.desa ?? [])].map(row => [row.id, row])), [geo]);
  const names = useMemo(() => {
    const terms = normalizedName(query);
    if (!terms) return [];
    return [...index.values()].filter(({id, nama}) => normalizedName(nama).includes(terms) || id.includes(terms)).slice(0, 10);
  }, [index, query]);
  const activeExtent = query.trim() ? countyExtent : extent;
  const bbox = activeExtent.map(n => Number(n.toFixed(5))).join(",");
  const args = new URLSearchParams({bbox, layers: [...activeLayers].sort().join(","), q: query.trim(),
    limit: "90", offset: String(offset)});
  if (district && !query.trim()) args.set("admin", village || district);
  const queryString = args.toString();

  useEffect(() => {
    const controller = new AbortController();
    void read<Geography>("/wilayah-data/indeks", controller.signal)
      .then(setGeo).catch(() => { if (!controller.signal.aborted) setConnection(true); });
    void read<MapSnapshot>("/wilayah-data/snapshot", controller.signal)
      .then(setSnapshot).catch(() => { if (!controller.signal.aborted) setConnection(true); });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!activeLayers.length) return;
    const controller = new AbortController();
    const debounce = window.setTimeout(() => {
      void read<FeaturePage>("/wilayah-data/fitur?" + queryString, controller.signal)
        .then(result => { if (!controller.signal.aborted) setMatches({query: queryString, result}); })
        .catch(() => { if (!controller.signal.aborted) setMatches({query: queryString, failed: true}); });
    }, 180);
    return () => { window.clearTimeout(debounce); controller.abort(); };
  }, [queryString, activeLayers.length]);

  useEffect(() => {
    if (!lookup) return;
    const controller = new AbortController();
    void read<FeaturePage>("/wilayah-data/fitur?" + new URLSearchParams({id: lookup.id, limit: "1"}), controller.signal)
      .then(result => {
        const feature = result.features[0];
        if (feature && !controller.signal.aborted) {
          setSelected(feature);
          onFeatureSelect?.(feature);
        }
      }).catch(() => {});
    return () => controller.abort();
  }, [lookup, onFeatureSelect]);

  const result = matches?.query === queryString && activeLayers.length ? matches.result : undefined;
  const visible = result?.features;
  const overlay = useMemo(() => countyOverlay(visible ?? [], selected), [visible, selected]);
  const shownRegions = level === "kecamatan" ? geo?.kecamatan ?? emptyRows :
    (geo?.desa ?? []).filter(row => row.districtId === district);
  const rows = useMemo(() => shownRegions.map(row => ({...row,
    values: {social: null, economy: null, environment: null, spillover: null}})), [shownRegions]);

  const timedFocus = (center: [number, number], zoom: number) =>
    setFocus(prior => ({key: "pilih-" + ((Number(String(prior?.key).split("-").pop()) || 0) + 1), center, zoom}));

  function selectRegion(region: NamedRegion) {
    setDistrict(region.districtId ?? region.id);
    setVillage(region.districtId ? region.id : "");
    setLevel("desa");
    setSelected(undefined);
    setOffset(0);
    timedFocus([region.centroidLon, region.centroidLat], region.districtId ? 14.85 : 11.9);
    onRegionSelect?.(region.id);
  }

  function selectFeature(feature: SpatialFeature) {
    setSelected(feature);
    onFeatureSelect?.(feature);
    const [w, s, e, n] = geometryExtent(feature.geometry);
    timedFocus([(w + e) / 2, (s + n) / 2], Math.max(11, Math.min(15.4, 9 + Math.log2(.28 / Math.max(e - w, n - s, .001)))));
  }

  return <section className={"revc-spatial " + (className ?? "")} aria-label="Geografi Kabupaten Kendal">
    <div className="revc-map-head">
      <label>Cari wilayah atau objek
        <input type="search" value={query} maxLength={100} placeholder="Nama, kategori, atau kode BIG"
          onChange={event => {setQuery(event.target.value); setOffset(0);}}/>
      </label>
      <span>30 November 2026 WIB</span>
    </div>
    <div className="revc-spatial-grid">
      <div className="revc-map-column">
        <WilayahMap condition imagery={showImagery} atlasBuildings={showAtlasBuildings} level={level} rows={rows} dimension="social"
          chosen={village || district} overlay={overlay} site={site} focus={focus}
          onViewport={viewport => {
            if (viewport.extent[2] - viewport.extent[0] > .00005 && viewport.extent[3] - viewport.extent[1] > .00005) {
              setExtent(viewport.extent);
            }
            onViewport?.(viewport);
          }}
          onSelect={id => {const item = index.get(id); if (item) selectRegion(item);}}
          onObjectSelect={id => setLookup(prior => ({id, token: (prior?.token ?? 0) + 1}))}/>
        <details className="revc-layers">
          <summary>Lapisan dan sumber data</summary>
          <label><input type="checkbox" checked={showAtlasBuildings}
            onChange={event => setShowAtlasBuildings(event.target.checked)}/> Mesh bangunan Atlas · konteks 3D</label>
          <label><input type="checkbox" checked={showImagery} onChange={event => setShowImagery(event.target.checked)}/>
            Citra Atlas · Juli 2024–Agustus 2025</label>
          {(snapshot?.layers ?? []).map(layer => <div key={layer.id}>
            {layer.status === "available" ? <label><input type="checkbox" checked={activeLayers.includes(layer.id)}
              onChange={event => {
                setActiveLayers(prior => event.target.checked ? [...prior, layer.id] : prior.filter(item => item !== layer.id));
                if (!event.target.checked && selected?.properties.layer === layer.id) setSelected(undefined);
                setOffset(0);
              }}/>{layer.title} <small>{number.format(layer.count ?? 0)} objek · {layer.mappedVillages}/286 desa/kel.</small></label> :
              <p>{layer.title} · {layer.reason}</p>}
          </div>)}
          {snapshot?.audit && <p>Bangunan dengan tag tinggi · {number.format(snapshot.audit.buildingsWithHeight)} dari
            {" "}{number.format(snapshot.audit.featureCounts.building ?? 0)} terpetakan.</p>}
          {(snapshot?.sources ?? []).map(source => <div className="revc-source" key={source.id}>
            <strong>{source.title}</strong> · {source.placement === "baseline" ? "Kondisi awal" : "Konteks tambahan"}
            <p>Periode {source.observedPeriod ?? "belum terbukti"} · Rilis {source.releasedAt ?? "belum dipastikan"}
              {" · "}Akses {source.accessedAt ?? "belum tercatat"}</p>
            <p>{source.resolution} · {source.rights}</p>
            {source.url && /^https:\/\//.test(source.url) && <p><a href={source.url}>{source.attribution}</a></p>}
          </div>)}
        </details>
      </div>
      <div className="revc-inspector">
        <div className="revc-crumbs">
          <button type="button" onClick={() => {setLevel("kecamatan"); setDistrict(""); setVillage(""); setOffset(0);
            timedFocus([110.143, -7.01], 9.3); onRegionSelect?.("33.24");}}>Kabupaten Kendal</button>
          {district && <button type="button" onClick={() => {const item = index.get(district); if (item) selectRegion(item);}}>
            {index.get(district)?.nama ?? district}</button>}
        </div>
        <label>{level === "kecamatan" ? "Kecamatan" : "Desa atau kelurahan"}
          <select value={level === "kecamatan" ? "" : village} onChange={event => {
            const item = index.get(event.target.value);
            if (item) selectRegion(item);
          }}>
            <option value="">Pilih wilayah</option>
            {shownRegions.map(row => <option key={row.id} value={row.id}>{row.nama} · {row.id}</option>)}
          </select>
        </label>
        {names.length > 0 && <ul className="revc-list" aria-label="Hasil pencarian wilayah">
          {names.map(region => <li key={region.id}><button type="button" onClick={() => selectRegion(region)}>{region.nama} · {region.id}</button></li>)}
        </ul>}
        {selected && <section className="revc-object" aria-label="Detail objek">
          <strong>{selected.properties.name ?? "Nama belum dipetakan"}</strong>
          <dl>
            <dt>Jenis</dt><dd>{selected.properties.category}</dd>
            <dt>ID objek</dt><dd>{selected.id}</dd>
            <dt>Wilayah</dt><dd>{selected.properties.adminIds.map(id => index.get(id)?.nama ?? id).join(", ") || "Belum teralokasi"}</dd>
            <dt>Tinggi</dt><dd>{selected.properties.heightM === null ? "Belum tersedia" :
              number.format(selected.properties.heightM) + " m · tag OSM, perlu verifikasi"}</dd>
            <dt>Izin</dt><dd>{selected.properties.rights}</dd>
            <dt>Referensi</dt><dd>{selected.properties.sourceObjectRefs.join(", ")}</dd>
            <dt>Sumber</dt><dd>{selected.properties.sourceIds.map(id => snapshot?.sources.find(row => row.id === id)?.title ?? id).join(", ")}</dd>
          </dl>
        </section>}
        <div className="revc-list-header">
          <strong>Objek terpetakan</strong>
          {result && <small>{number.format(result.total)} {query.trim() ? "hasil" : "di tampilan ini"}</small>}
        </div>
        <p className="revc-status" role="status">{connection ? "Sebagian data lokasi gagal dimuat." :
          !activeLayers.length ? "Aktifkan lapisan untuk melihat objek." :
          matches?.query === queryString && matches.failed ? "Indeks objek lokal belum tersedia. Batas dan pilihan wilayah tetap tersedia." :
          result ? (result.total ? "" : "Tidak ada objek yang cocok.") : "Memuat objek…"}</p>
        {!!visible?.length && <ul className="revc-list" aria-label="Daftar objek">
          {visible.map(feature => <li key={feature.id}><button type="button" onClick={() => selectFeature(feature)} aria-pressed={selected?.id === feature.id}>
            <span>{feature.properties.name ?? feature.properties.category}</span><small>{feature.properties.layer}</small>
          </button></li>)}
        </ul>}
        {result && (offset > 0 || result.nextOffset !== null) && <div className="revc-crumbs">
          <button type="button" disabled={!offset} onClick={() => setOffset(Math.max(0, offset - 90))}>Sebelumnya</button>
          <button type="button" disabled={result.nextOffset === null} onClick={() => setOffset(result.nextOffset ?? 0)}>Selanjutnya</button>
        </div>}
      </div>
    </div>
  </section>;
}

export default CountySpatialMap;
