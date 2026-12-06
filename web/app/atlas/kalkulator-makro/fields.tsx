import { useId, type ReactNode } from "react";
import type { Source } from "./data";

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

export function NumberField({ label, value, onChange, min, max, step = "any", description }: {
  label: string; value: string; onChange: (value: string) => void; min?: number; max?: number; step?: string; description?: string;
}) {
  const id = useId();
  return <label><span id={id}>{label}</span><input type="number" aria-labelledby={id} aria-describedby={description ? `${id}-hint` : undefined}
    value={value} onChange={event => onChange(event.target.value)} min={min} max={max} step={step}/>{description && <small id={`${id}-hint`}>{description}</small>}</label>;
}

export function Metrics({ values }: { values: [string, ReactNode][] }) {
  return <dl className="calc-metrics">{values.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>;
}
