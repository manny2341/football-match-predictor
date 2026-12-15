import type { Pick } from "@/lib/api";
import { confidenceBand } from "@/lib/trackRecord";
import { slipAdjustmentNote } from "../../../shared/accumulatorChance";

/**
 * "Chance all N legs land", coloured by the same band as a pick card, with
 * the losses spelled out and one line saying why it is below the product of
 * the chances printed on the legs. Without that line a reader who multiplies
 * 84% x 81% x 77% gets 52%, sees a lower figure, and takes it for a bug.
 */
export function SlipChance({
  legs, prob, naive, penalty,
}: { legs: Pick[]; prob: number; naive: number; penalty: number }) {
  const band = confidenceBand(prob);
  const pct = Math.round(prob * 100);
  const note = slipAdjustmentNote({
    prob, naive, penalty,
    calibrated: legs.length > 0 && legs.every((leg) => typeof leg.calibrated_prob === "number"),
  });
  return (
    <div className={`rounded-xl border p-3 ${band.border} ${band.bg}`}>
      <div className="text-ink-tertiary text-caption uppercase tracking-widest">
        Chance all {legs.length} legs land
      </div>
      <div className="mt-1 flex items-center gap-2">
        <span className={`font-display text-h1 font-bold tabular-nums ${band.fg}`}>{pct}%</span>
        <span className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${band.fg} ${band.border}`}>
          {band.label}
        </span>
      </div>
      <div className="text-caption text-ink-secondary mt-1">
        so it loses about {100 - pct} times in 100
      </div>
      {note && <p className="text-caption text-ink-tertiary mt-2 leading-snug">{note}</p>}
    </div>
  );
}
