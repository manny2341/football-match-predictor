/**
 * The band a pick's chance falls in, for the badge on each pick.
 *
 * Same thresholds and labels as the website's confidenceBand()
 * (web/lib/trackRecord.ts), so a pick reads "Strong" on both. Colours are
 * the web's dark-theme values: the app is dark only. The figure is
 * pick_prob, the number every pick is graded on, not the API's
 * `confidence` field, which is a ranking score and not a percentage.
 */
export type ChanceBand = {
  key: "long-shot" | "moderate" | "strong" | "high" | "very-high";
  label: string;
  fg: string;
  bg: string;
  border: string;
};

export function chanceBand(pickProb: number): ChanceBand {
  const pct = pickProb * 100;
  if (pct >= 95) return { key: "very-high", label: "Very high", fg: "rgb(110,231,183)", bg: "rgba(16,185,129,0.2)", border: "rgba(52,211,153,0.5)" };
  if (pct >= 80) return { key: "high", label: "High", fg: "rgb(42,186,179)", bg: "rgba(42,186,179,0.18)", border: "rgba(42,186,179,0.5)" };
  if (pct >= 65) return { key: "strong", label: "Strong", fg: "rgb(190,242,100)", bg: "rgba(132,204,22,0.15)", border: "rgba(163,230,53,0.4)" };
  if (pct >= 50) return { key: "moderate", label: "Moderate", fg: "rgb(240,195,74)", bg: "rgba(240,195,74,0.15)", border: "rgba(240,195,74,0.4)" };
  return { key: "long-shot", label: "Long-shot", fg: "#c9d1d9", bg: "#21262d", border: "#30363d" };
}
