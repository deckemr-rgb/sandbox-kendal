import { useId, type ReactNode } from "react";
import type { Source } from "./data";
import { EvidenceValue, type SourceEvidence } from "../../komponen/SourceEvidence";

const numberFormat = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 2 });
const fixedPercent = new Intl.NumberFormat("id-ID", { style: "percent", minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dateFormat = new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const hasNumber = (value?: number | null): value is number => typeof value === "number" && Number.isFinite(value);
export const format = (value?: number | null) => hasNumber(value) ? numberFormat.format(value) : "—";
export const percentage = (value?: number | null) => hasNumber(value) ? format(value) + "%" : "—";
export const percentageFixed = (value?: number | null) => hasNumber(value) ? fixedPercent.format(value / 100) : "—";
export const numeric = (value: string) => value.trim() === "" ? NaN : Number(value);

export function dateLabel(value: string) {
  const date = new Date(`${value.slice(0, 10)}T00:00:00Z`);
  return Number.isNaN(date.getTime()) ? value : dateFormat.format(date);
}

export function SourceLine({ source, label }: { source?: Source; label?: string }) {
  if (!source) return null;
  const date = source.revision_at ?? source.released_at;
  return <p className="calc-meta">{label && <>{label} · </>}{source.publisher} · {source.observation_period} · {source.url ?
    <a href={source.url}>{source.title}</a> : source.title}{date && <>
      {source.revision_at ? " · diperbarui " : " · rilis "}<time dateTime={date}>{dateLabel(date)}</time>
    </>}</p>;
}

export function NumberField({ label, value, onChange, min, max, step = "any", description, evidence }: {
  label: string; value: string; onChange: (value: string) => void; min?: number; max?: number; step?: string; description?: string;
  evidence: SourceEvidence;
}) {
  const id = useId();
  return <div className="calc-number-field">
    <label htmlFor={id}>{label}</label>
    <div className="calc-number-input"><input id={id} type="number" aria-describedby={description ? `${id}-hint` : undefined}
      value={value} onChange={event => onChange(event.target.value)} min={min} max={max} step={step}/>
      <EvidenceValue evidence={evidence}>Sumber</EvidenceValue>
    </div>
    {description && <small id={`${id}-hint`}>{description}</small>}
  </div>;
}

export type Metric = [label: string, value: ReactNode, evidence: SourceEvidence];

export function Metrics({ values }: { values: Metric[] }) {
  return <dl className="calc-metrics">{values.map(([label, value, evidence]) => <div key={label}><dt>{label}</dt>
    <dd><EvidenceValue evidence={evidence}>{value}</EvidenceValue></dd></div>)}</dl>;
}
