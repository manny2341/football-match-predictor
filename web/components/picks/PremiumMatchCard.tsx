"use client";

import type { PersonalizedPick } from "@/lib/personalize";
import { deriveReasons } from "@/lib/reasons";
import { confidenceBand } from "@/lib/trackRecord";
import { formatFixtureDate } from "@/lib/format";
import { TeamLogo } from "@/components/TeamLogo";
import { RadialConfidence } from "./RadialConfidence";
import { AIInsightPanel } from "./AIInsightPanel";
import { ActionRow } from "./ActionRow";
import { DecisionPanel } from "@/components/DecisionPanel";
import { decisionFromPick } from "@/lib/decision";
import { displayPickTerms } from "@/lib/pickLabel";

interface Props {
  pick: PersonalizedPick;
  rank: number;
}

export function PremiumMatchCard({ pick: p, rank }: Props) {
  const reasons = deriveReasons(p);
  const band = confidenceBand(p.pick_prob);
  const dateStr = p.date ? formatFixtureDate(p.date) : null;
  const { market: marketLabel, selection: selectionLabel } = displayPickTerms(p);

  return (
    <article
      /* motion-rise supplies the entrance (its `backwards` fill holds the
         from-state through the delay, which is what the old opacity-0 +
         fillMode:forwards pair was working around). motion-card replaces
         `transition-all`, which transitioned layout properties too and forced
         a style recalc on every hover of a dense list. */
      className="group motion-rise motion-card relative rounded-3xl border border-outline-subtle bg-surface-raised/70 backdrop-blur-sm shadow-md overflow-hidden"
      style={{
        // Step comes from the token, capped so the last card in a 25-pick
        // feed isn't blank for a second and a half.
        animationDelay: `calc(var(--motion-stagger) * ${Math.min(rank - 1, 8)})`,
      }}
    >
      {/* Rank strip */}
      <div className={`absolute left-0 top-0 bottom-0 w-1 ${band.bg.replace("/15", "")} ${band.bg.replace("/20", "")} opacity-80`} aria-hidden="true" />

      <div className="p-4 sm:p-5 space-y-4">
        {/* Top meta row: rank badge + league + date/kickoff */}
        <div className="flex items-center gap-2 text-caption text-ink-tertiary">
          <span className={`inline-flex items-center justify-center min-w-[26px] h-[26px] px-1.5 rounded-md font-display font-extrabold text-body-sm border ${band.fg} ${band.bg} ${band.border} tabular-nums`}>
            #{rank}
          </span>
          <span aria-hidden="true">{p.flag}</span>
          <span className="text-ink-secondary font-medium truncate">{p.league_name}</span>
          {dateStr && (
            <>
              <span className="opacity-40" aria-hidden="true">·</span>
              <span className="text-ds-accent font-semibold whitespace-nowrap">{dateStr}</span>
            </>
          )}
        </div>

        {/* Teams + radial confidence */}
        <div className="flex items-center gap-3">
          <div className="flex-1 min-w-0 space-y-1.5">
            <TeamRow team={p.home} logoSize={30} />
            <div className="text-caption text-ink-tertiary uppercase tracking-widest font-bold pl-1">VS</div>
            <TeamRow team={p.away} logoSize={30} />
          </div>
          <RadialConfidence value={p.pick_prob} size={72} stroke={7} showLabel />
        </div>

        {/* Prediction + odds badges */}
        <div className="flex flex-wrap items-center gap-1.5">
          {marketLabel && (
            <span className="text-caption uppercase tracking-widest px-2.5 py-1 rounded-full bg-surface-hover border border-outline-subtle text-ink-tertiary font-semibold">
              {marketLabel}
            </span>
          )}
          <span className={`text-body-sm px-3 py-1 rounded-full font-bold bg-gradient-brand text-white shadow-glow-brand`}>
            {selectionLabel}
          </span>
          {/* "@ 2.35" reads as a price you can take. It is the model's own
              fair price — 1 / its probability — and for every league whose
              feed carries no market there is no bookmaker quote to compare it
              with. A real price carries margin and is always shorter, so
              labelling this one honestly matters more than it looks. */}
          <span
            className="text-caption bg-gold/15 text-ds-warn border border-gold/40 px-2.5 py-1 rounded-full font-bold tabular-nums"
            title={p.book_odds == null
              ? "Model's own fair price (1 ÷ probability). No bookmaker market available for this league."
              : "Model's fair price, shown next to the bookmaker's."}
          >
            {p.book_odds == null ? "Fair " : "@ "}{p.fair_odds.toFixed(2)}
          </span>
          {p.book_odds != null && (
            <span className="text-caption bg-surface-hover border border-outline-subtle text-ink-secondary px-2.5 py-1 rounded-full font-semibold tabular-nums">
              Book {p.book_odds.toFixed(2)}
            </span>
          )}
          {p.actual_score && (
            <span className={`ml-auto inline-flex items-center gap-1 text-caption font-bold px-2.5 py-1 rounded-full border ${
              p.correct ? "text-ds-accent bg-ng-green/15 border-ng-green/40" : "text-danger bg-danger/15 border-danger/40"
            }`}>
              <span aria-hidden="true">{p.correct ? "✓" : "✗"}</span>
              {p.home} {p.actual_score.home}–{p.actual_score.away} {p.away}
            </span>
          )}
        </div>

        {/* Personalisation boost tags */}
        {p.personal_reasons.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {p.personal_reasons.map((r, i) => (
              <span
                key={i}
                className="text-caption bg-ng-green/12 text-ds-accent border border-ng-green/30 px-2 py-0.5 rounded-full"
              >
                ⭐ {r}
              </span>
            ))}
          </div>
        )}

        {/* AI Insight expandable */}
        <AIInsightPanel
          reasons={reasons}
          personalTag={p.personal_reasons[0]}
        />

        {/* Action row */}
        <ActionRow pick={p} />

        <details className="group/decision rounded-ds-md border border-ds-border bg-ds-inset">
          <summary className="min-h-11 cursor-pointer select-none px-3 py-3 text-ds-sm font-semibold text-ds-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ds-accent">
            Compare bookmaker odds or use this pick elsewhere
          </summary>
          <div className="border-t border-ds-border p-3">
            <DecisionPanel context={decisionFromPick(p)} />
          </div>
        </details>
      </div>
    </article>
  );
}

function TeamRow({ team, logoSize }: { team: string; logoSize: number }) {
  return (
    <div className="flex items-center gap-2 min-w-0">
      <TeamLogo team={team} size={logoSize} />
      <span className="font-display font-bold text-ink-primary truncate text-body">
        {team}
      </span>
    </div>
  );
}
