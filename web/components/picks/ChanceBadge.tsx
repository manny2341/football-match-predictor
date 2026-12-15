import { confidenceBand } from "@/lib/trackRecord";

/** The model's chance for one prediction, coloured by band: "84% HIGH".
 *  pick_prob, the graded figure; the API's `confidence` field is a ranking
 *  score (chance x market weight x date boost), not a percentage. Used on pick
 *  cards and on accumulator legs so a pick reads the same in both places. */
export function ChanceBadge({ probability, size = "large" }: { probability: number; size?: "large" | "small" }) {
  const band = confidenceBand(probability);
  const pct = Math.round(probability * 100);
  const small = size === "small";
  return (
    <div
      role="img"
      aria-label={`${pct}% estimated chance (${band.label})`}
      className={`flex shrink-0 flex-col items-center rounded-md border ${small ? "min-w-14 px-1.5 py-1" : "min-w-16 px-2 py-1.5"} ${band.bg} ${band.border}`}
    >
      <span className={`font-display font-bold leading-none tabular-nums ${small ? "text-body" : "text-h3"} ${band.fg}`}>{pct}%</span>
      <span className={`font-semibold uppercase tracking-wide text-ink-secondary ${small ? "mt-0.5 text-[9px]" : "mt-1 text-[10px]"}`}>{band.label}</span>
    </div>
  );
}
