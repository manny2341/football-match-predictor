/**
 * Currency + number formatting helpers (mirror of web/lib/format.ts).
 */
const NAIRA = "₦";

export function formatNaira(value: number, compact = true): string {
  if (!Number.isFinite(value)) return `${NAIRA}0`;
  const abs = Math.abs(value);
  const sign = value < 0 ? "-" : "";
  if (!compact || abs < 1000) return `${sign}${NAIRA}${Math.round(abs).toLocaleString("en-NG")}`;
  if (abs < 1_000_000)         return `${sign}${NAIRA}${trim(abs / 1000, 1)}k`;
  if (abs < 1_000_000_000)     return `${sign}${NAIRA}${trim(abs / 1_000_000, 2)}m`;
  return `${sign}${NAIRA}${trim(abs / 1_000_000_000, 2)}b`;
}

export function formatOdds(odds: number | null | undefined, digits = 2): string {
  if (odds == null || !Number.isFinite(odds)) return "–";
  return odds.toFixed(digits);
}

export function formatPct(prob: number, digits = 0): string {
  if (!Number.isFinite(prob)) return "–";
  const pct = prob > 1 ? prob : prob * 100;
  return `${pct.toFixed(digits)}%`;
}

export function formatCount(n: number, compact = true): string {
  if (!Number.isFinite(n)) return "0";
  const abs = Math.abs(n);
  if (!compact || abs < 1000) return n.toLocaleString("en-NG");
  if (abs < 1_000_000)        return `${trim(n / 1000, 1)}k`;
  if (abs < 1_000_000_000)    return `${trim(n / 1_000_000, 2)}m`;
  return `${trim(n / 1_000_000_000, 2)}b`;
}

function trim(x: number, digits: number): string {
  const s = x.toFixed(digits);
  return s.replace(/\.?0+$/, "");
}
