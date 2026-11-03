"use client";

import { TeamLogo } from "@/components/TeamLogo";

export interface MatchCardProps {
  home: string;
  away: string;
  league?: string;
  flag?: string;
  date?: string | null;
  pickLabel?: string;
  pickProb?: number;    // 0..1
  bookOdds?: number | null;
  score?: { home: number; away: number } | null;
  correct?: boolean | null;
  onClick?: () => void;
  compact?: boolean;
}

/**
 * Bookmaker-style match card. Team crests on either side of the versus panel,
 * pick label + confidence chip inline, optional final-score box on the right.
 *
 * Team names wrap rather than truncate, and the initials badges step aside on
 * phones: at 390px they left "Mj… v Ka…" and "N… v Ev…" on the home page,
 * a results record nobody could read.
 */
export function MatchCard({
  home, away, league, flag, date,
  pickLabel, pickProb, bookOdds,
  score, correct,
  onClick, compact,
}: MatchCardProps) {
  const pct = pickProb != null ? Math.round(pickProb * 100) : null;
  const settled = correct != null;

  const border = settled
    ? correct ? "border-l-4 border-l-success" : "border-l-4 border-l-danger"
    : "";

  return (
    <div
      onClick={onClick}
      className={`card ${onClick ? "card-interactive" : ""} ${border} p-4 space-y-3 animate-slide-up`}
    >
      {(league || date) && (
        <div className="flex items-center gap-2 text-caption text-ink-tertiary">
          {flag && <span>{flag}</span>}
          {league && <span className="font-semibold tracking-wide uppercase">{league}</span>}
          {date && <span>· {date}</span>}
        </div>
      )}

      <div className="flex items-center gap-3">
        <div className="flex-1 flex items-center gap-3 min-w-0">
          <span className="hidden sm:block"><TeamLogo team={home} size={compact ? 28 : 36} /></span>
          <div className="min-w-0">
            <div className="font-semibold leading-tight text-ink-primary [overflow-wrap:anywhere]">{home}</div>
            <div className="text-caption text-ink-tertiary">Home</div>
          </div>
        </div>

        <div className="text-center px-2">
          {score ? (
            <div className="font-display font-bold text-h2 text-ink-primary tabular-nums">
              {score.home}<span className="text-ink-tertiary mx-1">–</span>{score.away}
            </div>
          ) : (
            <div className="text-caption text-ink-tertiary tracking-widest">VS</div>
          )}
        </div>

        <div className="flex-1 flex items-center gap-3 min-w-0 justify-end">
          <div className="min-w-0 text-right">
            <div className="font-semibold leading-tight text-ink-primary [overflow-wrap:anywhere]">{away}</div>
            <div className="text-caption text-ink-tertiary">Away</div>
          </div>
          <span className="hidden sm:block"><TeamLogo team={away} size={compact ? 28 : 36} /></span>
        </div>
      </div>

      {pickLabel && (
        <div className="flex items-center justify-between gap-3 pt-3 border-t border-outline-subtle">
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-caption text-ink-tertiary uppercase tracking-widest">Pick</span>
            <span className="font-semibold text-ink-primary truncate">{pickLabel}</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {pct != null && (
              <span className="text-caption bg-surface-hover border border-outline-subtle text-ink-secondary px-2 py-1 rounded-md font-semibold">
                {pct}%
              </span>
            )}
            {bookOdds != null && (
              <span className="text-caption bg-ds-warn/10 border border-ds-warn/40 text-ds-warn px-2 py-1 rounded-md font-bold tabular-nums">
                @{bookOdds.toFixed(2)}
              </span>
            )}
            {settled && (
              <span className={`text-body-sm ${correct ? "text-success" : "text-danger"}`}>
                {correct ? "✓" : "✗"}
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
