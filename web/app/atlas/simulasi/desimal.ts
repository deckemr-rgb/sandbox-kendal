// Aritmetika desimal tetap (BigInt) agar rantai aliran tidak kena galat pembulatan float.
const SCALE = 18;
const ONE = 10n ** BigInt(SCALE);

export function parseDecimal(text: string): bigint | null {
  const m = /^(-?)(\d+)(?:[.,](\d+))?$/.exec(text.trim());
  if (!m) return null;
  const frac = ((m[3] ?? "") + "0".repeat(SCALE)).slice(0, SCALE);
  const v = BigInt(m[2] + frac);
  return m[1] ? -v : v;
}
export const mulDecimal = (a: bigint, b: bigint) => (a * b) / ONE;
export function decimalToString(v: bigint): string {
  const neg = v < 0n;
  const abs = (neg ? -v : v).toString().padStart(SCALE + 1, "0");
  const int = abs.slice(0, -SCALE), frac = abs.slice(-SCALE).replace(/0+$/, "");
  return (neg ? "-" : "") + int + (frac ? "." + frac : "");
}
/** Persen (mis. "60") menjadi rasio 0,6. */
export function percentToRatio(text: string): bigint | null {
  const p = parseDecimal(text);
  return p === null || p < 0n ? null : p / 100n;
}
export function ratioToPercent(ratio: string): string {
  const v = parseDecimal(ratio);
  return v === null ? "" : decimalToString(v * 100n);
}
