import type { ReactNode } from "react";

const numberFormat = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 2 });
export const format = (value?: number | null) => value == null ? "—" : numberFormat.format(value);
export const percentage = (value?: number | null) => value == null ? "—" : format(value) + "%";
export const numeric = (value: string) => value.trim() === "" ? NaN : Number(value);

export function NumberField({ label, value, onChange, min, max, step = "any" }: {
  label: string; value: string; onChange: (value: string) => void; min?: number; max?: number; step?: string;
}) {
  return <label>{label}<input type="number" value={value} onChange={event => onChange(event.target.value)} min={min} max={max} step={step}/></label>;
}

export function Metrics({ values }: { values: [string, ReactNode][] }) {
  return <dl className="calc-metrics">{values.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>;
}
