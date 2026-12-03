
"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useState, type ComponentProps } from "react";
import { formatNumber, type RunBundle, type Metric, type Scenario, type Spatial } from "./county-contract";
import { Value } from "./county-values";
import { metrics, type Dimension, type District, type Geography, type RegionResult } from "./projection";

const WilayahMap = dynamic(() => import("./map").then(module => module.WilayahMap), {
  ssr: false,
  loading: () => <div className="kw-map-frame"><p className="kw-map-message" role="status">Memuat peta wilayah…</p></div>,
});

type Selection = { district: string; village: string };
type MapRow = District & { values: Record<Dimension, number | null> };
type Props = {
  bundle: RunBundle;
  spatial?: Spatial;
  metric?: Metric;
  dimension: Dimension;
  year: number;
  geo?: Geography;
  scenario: Scenario;
  baseline?: Scenario;
};

const regionId = (code: string) => "county-region-" + code;
const parentCode = (code: string) => code.slice(0, code.lastIndexOf("."));
const fallbackRow = (id: string): District => ({ id, nama: id, centroidLat: 0, centroidLon: 0 });

export function CountyGeography({ bundle, spatial, metric, dimension, year, geo, scenario, baseline }: Props) {
  const [selected, setSelected] = useState<Selection>({ district: "", village: "" });
  const [focus, setFocus] = useState<{ id: string }>();
  useEffect(() => {
    if (focus) document.getElementById(focus.id)?.focus();
  }, [focus]);

  const metricId = metric?.metric_id;
  const { district, village } = selected;
  const layers = district ? spatial?.villages : spatial?.districts;
  const site = geo?.desa.find(row => row.id === scenario.village_id);
  const siteCoordinates = useMemo<[number, number] | undefined>(() => site ? [site.centroidLon, site.centroidLat] : undefined, [site]);
  const districtName = geo?.kecamatan.find(row => row.id === district)?.nama ?? district;
  const villageRow = geo?.desa.find(row => row.id === village);
  const villageName = villageRow?.nama ?? village;
  const villageKind = villageRow?.kind ?? "Desa/kelurahan";
  const level = district ? "desa" : "kecamatan";
  const scope = village ? villageKind + " " + villageName : district ? "Kecamatan " + districtName : "Kabupaten Kendal";
  const scopeMetrics = village ? spatial?.villages[village] : district ? spatial?.districts[district] : spatial?.county;
  const activeMeasure = metricId ? scopeMetrics?.[metricId] : undefined;

  const rows = useMemo(() => {
    const candidates = district ? (geo?.desa.filter(row => row.districtId === district) ?? []) : (geo?.kecamatan ?? []);
    const byId = new Map<string, District>(candidates.map(row => [row.id, row]));
    for (const code of Object.keys(layers ?? {})) {
      if ((!district || parentCode(code) === district) && !byId.has(code)) byId.set(code, fallbackRow(code));
    }
    return [...byId.values()].sort((a, b) => a.nama.localeCompare(b.nama, "id"));
  }, [district, geo, layers]);

  const mapRows = useMemo<MapRow[]>(() => rows.filter(row => row.centroidLat !== 0).map(row => {
    const raw = metricId ? layers?.[row.id]?.[metricId]?.value : null;
    return { ...row, values: { social: null, economy: null, environment: null, spillover: null,
      [dimension]: raw === null || raw === undefined ? null : Number(raw) } };
  }), [dimension, layers, metricId, rows]);

  function choose(code: string, fromTable = false) {
    const currentVillage = geo?.desa.find(row => row.id === code);
    const inVillageLayer = district && (currentVillage || layers?.[code]);
    if (fromTable && !rows.some(row => row.id === code)) return;
    if (district && !inVillageLayer) return;
    setSelected(district ? { district: currentVillage?.districtId ?? parentCode(code), village: code } : { district: code, village: "" });
    if (fromTable) setFocus({ id: "county-scope" });
  }

  function back() {
    const previous = village || district;
    setSelected(village ? { district, village: "" } : { district: "", village: "" });
    setFocus({ id: regionId(previous) });
  }

  if (!metric || !metricId) return <p className="kw-warning">Katalog indikator spasial belum tersedia.</p>;

  const mapProps: ComponentProps<typeof WilayahMap> & { presentation: { title: string; unit: string; color: string } } = {
    // BASE types declare numeric values. The REV C map contract supports null and presentation.
    level, rows: mapRows as RegionResult[], dimension, chosen: village || district, site: siteCoordinates, onSelect: choose,
    presentation: { title: metric.label, unit: metric.unit, color: metrics[dimension].color },
  };

  return <div className="kw-breakdown" data-run-id={bundle.run_id}>
    <WilayahMap {...mapProps}/>
    <p className="kw-map-note">{metric.label} · {metric.unit} · {year}. Warna dan nilai merujuk perubahan terhadap kondisi tanpa proyek. Penanda menunjukkan tapak. Distribusi berbasis asumsi wilayah memerlukan verifikasi. Interpretasi paparan memerlukan data tersendiri.</p>
    {metricId === "leakage" && <p className="kw-map-note">Belanja pemasok luar Kendal tercatat di pos Luar Kendal.</p>}
    {["construction_fte_years", "operation_fte", "local_procurement", "supplier_va", "net_va"].includes(metricId) &&
      <p className="kw-map-note">Radius proksi distribusi · Skenario {scenario.inputs.radius_km == null ? "belum tersedia" : formatNumber(scenario.inputs.radius_km) + " km"} · Tanpa proyek {baseline?.inputs.radius_km == null ? "belum tersedia" : formatNumber(baseline.inputs.radius_km) + " km"}.</p>}
    {!geo && <p className="kw-warning">Indeks wilayah belum tersedia. Rincian paket tersimpan ditampilkan dengan kode wilayah.</p>}
    {!spatial && <p className="kw-warning">Paket run belum memuat sebaran untuk tahun ini.</p>}
    <div className="kw-highlight">
      <h3 id="county-scope" tabIndex={-1}>{scope}</h3>
      <Value measure={activeMeasure} unit={metric.unit}/>
      {district && <button type="button" className="kw-secondary" onClick={back}>
        Kembali ke {village ? "kecamatan " + districtName : "Kabupaten Kendal"}
      </button>}
    </div>
    <div className="kw-table" tabIndex={0} role="region" aria-label="Gulir rincian wilayah">
      <table aria-label="Rincian wilayah">
        <thead><tr><th scope="col">Wilayah</th><th scope="col">Perubahan · {metric.unit}</th></tr></thead>
        <tbody>{rows.map(row => {
          const kind = geo?.desa.find(item => item.id === row.id)?.kind.toLowerCase() ?? "desa/kelurahan";
          return <tr key={row.id} data-selected={row.id === village}><th scope="row">
            <button type="button" id={regionId(row.id)} aria-current={row.id === village ? "true" : undefined}
              aria-label={district ? "Pilih " + kind + " " + row.nama : "Buka kecamatan " + row.nama}
              onClick={() => choose(row.id, true)}>{row.nama}</button>
          </th><td><Value measure={layers?.[row.id]?.[metricId]}/></td></tr>;
        })}</tbody>
      </table>
    </div>
    <dl className="kw-geo-notes">
      <div><dt>Belum teralokasi di Kendal</dt><dd><Value measure={spatial?.unallocated[metricId]} unit={metric.unit}/></dd></div>
      <div><dt>Luar Kendal</dt><dd><Value measure={spatial?.outside[metricId]} unit={metric.unit}/></dd></div>
    </dl>
  </div>;
}
