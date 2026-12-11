import type { CSSProperties } from "react";
import { ArrowLeft } from "lucide-react";
import { EvidenceValue, type SourceEvidence } from "../../komponen/SourceEvidence";
import calibration from "../../../../contracts/kendal/port-calibration-v1.json";
import { populationSource } from "./project-evidence";
import type { ProjectSnapshot, ProjectYear } from "./project-calculation";
import { formatImpact, impactIndicator, impactIndicators, impactLegend, impactQuality, impactStatus, impactValue,
  type IndicatorId, type MapMetric, type impactScale, type impactVillageList } from "./project-map-impact";

type EvidenceFor = (metric?: MapMetric, area?: string) => SourceEvidence;
const residents: Record<string, number> = calibration.references.population_villages;

export function ImpactMapControls({ snapshot, year, indicator, onIndicator, onYear, districts, district, onDistrict }: {
  snapshot: ProjectSnapshot; year: ProjectYear; indicator: IndicatorId; onIndicator: (id: IndicatorId) => void;
  onYear: (year: number) => void; districts: { id: string; name: string }[];
  district: string | null; onDistrict: (id: string | null) => void;
}) {
  return <div className="sim-project-map__impact-controls" role="group" aria-label="Pengaturan peta dampak">
    <label>Indikator peta<select aria-label="Indikator dampak peta" value={indicator} onChange={event => onIndicator(impactIndicator(event.target.value).id)}>
      {impactIndicators.map(item => <option value={item.id} key={item.id}>{item.label}</option>)}
    </select></label>
    <label>Tahun proyek<select aria-label="Tahun dampak peta" value={year.year} onChange={event => onYear(Number(event.target.value))}>
      {snapshot.years.map(item => <option value={item.year} key={item.year}>{item.year}</option>)}
    </select></label>
    <label>Kecamatan<select aria-label="Kecamatan dampak" value={district ?? ""} onChange={event => onDistrict(event.target.value || null)} disabled={!districts.length}>
      <option value="">Semua kecamatan</option>
      {districts.map(item => <option value={item.id} key={item.id}>{item.name}</option>)}
    </select></label>
  </div>;
}

export function ImpactMapLegend({ basis, unit, scope, scale, district, residual, county, unmatchedCount, versionChanged, evidenceFor, population }: {
  population: boolean;
  evidenceFor: EvidenceFor;
  basis?: string; unit: string; scope: string; scale: ReturnType<typeof impactScale>; district: boolean;
  residual?: MapMetric; county?: MapMetric; unmatchedCount: number; versionChanged: boolean;
}) {
  return <section className="sim-project-map__impact-legend" aria-label="Legenda dampak">
    <div className="sim-project-map__scale-heading">
      <h3>{population ? "Penduduk 2024" : "Dampak"} per {district ? "desa/kelurahan" : "kecamatan"}</h3><span>{unit}</span>
    </div>
    <ul className="sim-project-map__scale">
      {impactLegend(scale).map(item => <li key={item.text}><i aria-hidden="true" data-pattern={item.pattern || undefined}
        style={{ "--impact-swatch": item.color } as CSSProperties}/>{item.text}</li>)}
      <li><i className="sim-project-map__legend-pin" aria-hidden="true"/>Lokasi proyek</li>
    </ul>
    <div className="sim-project-map__impact-source">
      <p>{scope}</p>
      {!population && <p><strong>Dampak kabupaten yang belum teralokasi ke wilayah</strong> · <MetricSummary metric={residual} evidence={evidenceFor(residual,"Belum teralokasi")}/></p>}
      {impactValue(county) === null && county?.note && <p>{county.note}</p>}
      {!population && basis && <p>{basis}</p>}
      {unmatchedCount > 0 && <p>{unmatchedCount} entri dampak memiliki kode wilayah yang belum cocok dengan peta.</p>}
      {versionChanged && <p>Versi batas wilayah pada hasil perhitungan berbeda dari versi peta ini.</p>}
      <p><small>Batas wilayah · Badan Informasi Geospasial (BIG), olahan Atlas Kendal</small></p>
    </div>
  </section>;
}

function MetricSummary({ metric, evidence }: { metric?: MapMetric; evidence: SourceEvidence }) {
  return <><EvidenceValue evidence={evidence}>{formatImpact(metric)}</EvidenceValue>{impactValue(metric) !== null && <> · {impactStatus(metric)}</>}
    {metric?.quality && <> · {impactQuality(metric.quality)}</>}</>;
}

export function ImpactMapDistrict({ name, villages, metric, values, selectedVillage, onVillage, onBack, evidenceFor, population }: {
  population: boolean;
  evidenceFor: EvidenceFor;
  name: string; villages: ReturnType<typeof impactVillageList>; metric?: MapMetric; values: Map<string, MapMetric>;
  selectedVillage?: string; onVillage: (id: string) => void; onBack: () => void;
}) {
  const hasValues = villages.some(village => impactValue(values.get(village.id)) !== null);
  return <section className="sim-project-map__district-detail" aria-label={`Rincian kecamatan ${name}`}>
    <div className="sim-project-map__district-heading">
      <div><h3>Kecamatan {name}</h3><p><MetricSummary metric={metric} evidence={evidenceFor(metric,name)}/></p></div>
      <button type="button" onClick={onBack}><ArrowLeft size={15} aria-hidden="true"/>Semua kecamatan</button>
    </div>
    {metric?.note && <p className="sim-project-map__value-note">{metric.note}</p>}
    {!hasValues && <p className="sim-project-map__value-note">Belum ada nilai desa/kelurahan untuk indikator dan tahun ini.</p>}
    <table className="sim-project-map__village-table" aria-label={`Dampak desa dan kelurahan di ${name}`}>
      <thead><tr><th scope="col">Desa/kelurahan</th>{!population && <th scope="col">Penduduk 2024</th>}<th scope="col">{population ? "Penduduk 2024" : "Nilai dampak"}</th></tr></thead>
      <tbody>{villages.map(village => {
        const value = values.get(village.id);
        const isSelected = selectedVillage === village.id;
        return <tr key={village.id} data-village-id={village.id} data-selected={isSelected || undefined}
          data-impact-level="desa" data-region-id={village.id} data-impact-value={impactValue(value) ?? ""} data-impact-status={value?.status ?? "unknown"}>
          <th scope="row"><button type="button" aria-pressed={isSelected} onClick={() => onVillage(village.id)}>
            {village.nama}<small>{village.kind} · {village.id}</small></button></th>
          {!population && <td>{residents[village.id] !== undefined && <EvidenceValue evidence={{title:"Penduduk " + village.nama,kind:"source",artifacts:[populationSource],note:"Kode desa " + village.id}}>{residents[village.id].toLocaleString("id-ID")} jiwa</EvidenceValue>}</td>}
          <td><strong><EvidenceValue evidence={evidenceFor(value,village.nama)}>{formatImpact(value)}</EvidenceValue></strong>{impactValue(value) !== null && <small>{impactStatus(value)}</small>}
            {value?.quality && <small>{impactQuality(value.quality)}</small>}
            {value?.note && <small>{value.note}</small>}</td>
        </tr>;
      })}</tbody>
    </table>
  </section>;
}
