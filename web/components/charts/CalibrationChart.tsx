import { CALIBRATION_SMALL_SAMPLE, type CalibrationBand } from "@/lib/calibration";

const pct = (p: number) => `${Math.round(p * 100)}%`;

/**
 * One row per chance band: what the model said against how often those picks
 * won. Stacked rows rather than a table, so it fits a 375px phone without a
 * sideways scroll (see the Track Record phone list, 23 Nov 2026).
 *
 * Pure render. Every number arrives computed from settled picks.
 */
export function CalibrationChart({ bands }: { bands: CalibrationBand[] }) {
  if (!bands.length) {
    return <p className="text-body-sm text-ink-tertiary">No settled picks in this filter yet.</p>;
  }
  return (
    <ul className="space-y-4" aria-label="Model's stated chance against how often those picks won">
      {bands.map((b) => {
        const small = b.n < CALIBRATION_SMALL_SAMPLE;
        return (
          <li
            key={b.label}
            aria-label={`Picks the model rated ${b.label}: it said ${pct(b.predicted)} on average and ${pct(b.actual)} won, ${b.hits.toLocaleString()} of ${b.n.toLocaleString()}.${small ? " Small sample." : ""}`}
          >
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-body-sm font-semibold text-ink-primary">Rated {b.label}</span>
              <span className="text-caption tabular-nums text-ink-tertiary">
                {b.hits.toLocaleString()} won of {b.n.toLocaleString()}
                {small && <span className="ml-1 text-ds-warn">· small sample</span>}
              </span>
            </div>
            <div className="mt-2 space-y-1.5" aria-hidden="true">
              <div className="flex items-center gap-2">
                <span className="w-16 shrink-0 text-caption text-ink-tertiary">Said</span>
                <div className="h-2.5 flex-1 overflow-hidden rounded-sm bg-outline-subtle">
                  <div className="h-full rounded-sm bg-ink-tertiary/60" style={{ width: pct(b.predicted) }} />
                </div>
                <span className="w-10 shrink-0 text-right text-caption tabular-nums text-ink-secondary">{pct(b.predicted)}</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="w-16 shrink-0 text-caption text-ink-tertiary">Won</span>
                <div className="h-2.5 flex-1 overflow-hidden rounded-sm bg-outline-subtle">
                  <div className="h-full rounded-sm bg-ds-accent" style={{ width: pct(b.actual) }} />
                </div>
                <span className="w-10 shrink-0 text-right text-caption font-semibold tabular-nums text-ink-primary">{pct(b.actual)}</span>
              </div>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
