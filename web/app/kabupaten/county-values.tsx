
import { formatNumber, resultStatus, type Measure } from "./county-contract";

export function statusText(status: string) {
  return resultStatus[status] ?? status.replaceAll("_", " ");
}

const reasons: Record<string, string> = {
  CASHFLOW_MISSING: "Arus kas belum lengkap",
  IRR_INDETERMINATE: "IRR tidak dapat ditentukan",
  IRR_NO_ROOT: "IRR tidak terdefinisi",
  IRR_NON_UNIQUE: "IRR memiliki lebih dari satu nilai",
  NO_FUNDING_GAP: "Tidak ada gap pendanaan",
  LICENSED_RELEVANT_LOCAL_HISTORY_UNAVAILABLE: "Riwayat lokal yang relevan dan berizin belum tersedia",
};

export function reasonText(reason: string) {
  return reasons[reason] ?? reason.replaceAll("_", " ");
}

export function Value({ measure, unit, year = false }: { measure?: Measure; unit?: string; year?: boolean }) {
  const raw = measure?.value;
  const available = raw !== null && raw !== undefined;
  return <>
    <span className="kw-value" title={available ? raw : undefined}>{available ? (year ? raw : formatNumber(raw)) + (unit ? " " + unit : "") : "—"}</span>
    <small className="kw-value-status" title={measure?.reason_codes.join(", ") || undefined}>
      {measure ? statusText(measure.status) : "Tidak tercantum"}
      {measure?.reason_codes.length ? " · " + measure.reason_codes.map(reasonText).join(" · ") : ""}
    </small>
  </>;
}
