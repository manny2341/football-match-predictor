"use client";

import type { PersonalizedPick } from "@/lib/personalize";
import type { Pick } from "@/lib/api";
import { deriveReasons } from "@/lib/reasons";
import { confidenceBand } from "@/lib/trackRecord";
import { formatFixtureKickoff } from "@/lib/format";
import { TeamLogo } from "@/components/TeamLogo";
import { RadialConfidence } from "./RadialConfidence";
import { AIInsightPanel } from "./AIInsightPanel";
import { ActionRow } from "./ActionRow";
import { DecisionPanel } from "@/components/DecisionPanel";
import { decisionFromPick } from "@/lib/decision";
import { displayPickTerms } from "@/lib/pickLabel";
import { auditGroupedPredictions } from "@/lib/groupPicks";

interface Props {
  fixtureId: string;
  picks: PersonalizedPick[];
  rank: number;
}

type PickStatus = NonNullable<Pick["status"]>;

function statusFor(pick: Pick): PickStatus {
  if (pick.status) return pick.status;
  if (pick.correct == null) return "pending";
  return pick.correct ? "won" : "lost";
}

function statusPresentation(status: PickStatus): { label: string; className: string } {
  switch (status) {
    case "won":
      return { label: "Won", className: "border-ng-green/40 bg-ng-green/12 text-ds-accent" };
    case "lost":
      return { label: "Lost", className: "border-danger/40 bg-danger/12 text-danger" };
    case "void":
      return { label: "Void", className: "border-ds-warn/40 bg-gold/10 text-ds-warn" };
    default:
      return { label: "Pending", className: "border-outline-subtle bg-surface-hover text-ink-secondary" };
  }
}

function fixtureStatus(picks: Pick[]): string {
  const statuses = new Set(picks.map(statusFor));
  if (statuses.size === 1 && statuses.has("pending")) return "Scheduled";
  if (statuses.size === 1 && statuses.has("void")) return "Void";
  if (!statuses.has("pending")) return "Final";
  return "Part settled";
}

export function PremiumMatchCard({ fixtureId, picks, rank }: Props) {
  const fixture = picks[0];
  if (!fixture) return null;

  const fixtureBand = confidenceBand(Math.max(...picks.map((pick) => pick.pick_prob)));
  const headingId = `fixture-${fixtureId.replace(/[^a-zA-Z0-9_-]/g, "-")}`;
  const audit = auditGroupedPredictions(picks);

  return (
    <article
      aria-labelledby={headingId}
      className="cinematic-glass-card group motion-rise motion-card relative overflow-hidden rounded-3xl border border-outline-subtle bg-surface-raised/70 shadow-md backdrop-blur-sm"
      style={{
        animationDelay: `calc(var(--motion-stagger) * ${Math.min(rank - 1, 8)})`,
      }}
    >
      <div
        className={`absolute inset-y-0 left-0 w-1 ${fixtureBand.bg.replace("/15", "").replace("/20", "")} opacity-80`}
        aria-hidden="true"
      />

      <header className="space-y-4 border-b border-outline-subtle p-4 sm:p-5">
        <div className="flex flex-wrap items-center gap-2 text-caption text-ink-tertiary">
          <span className={`inline-flex h-[26px] min-w-[26px] items-center justify-center rounded-md border px-1.5 font-display text-body-sm font-extrabold tabular-nums ${fixtureBand.fg} ${fixtureBand.bg} ${fixtureBand.border}`}>
            #{rank}
          </span>
          <span aria-hidden="true">{fixture.flag}</span>
          <span className="font-medium text-ink-secondary">{fixture.league_name}</span>
          <span className="opacity-40" aria-hidden="true">·</span>
          <span className="rounded-full border border-outline-subtle bg-surface-hover px-2 py-0.5 font-semibold text-ink-secondary">
            {fixtureStatus(picks)}
          </span>
          <span className="font-mono text-ds-xs text-ink-muted sm:ml-auto">
            Match ID {fixtureId}
          </span>
        </div>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 space-y-2">
            <h3
              id={headingId}
              aria-label={`${fixture.home} v ${fixture.away}`}
              className="font-display text-h2 font-extrabold text-ink-primary"
            >
              <span>{fixture.home}</span>
              <span className="mx-2 font-medium text-ink-tertiary">v</span>
              <span>{fixture.away}</span>
            </h3>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-caption text-ink-secondary">
              <time dateTime={fixture.date || undefined}>
                Kickoff · {formatFixtureKickoff(fixture.date, fixture.kickoff_precision)}
              </time>
              <span aria-hidden="true">·</span>
              <span>
                {picks.length} prediction{picks.length === 1 ? "" : "s"}
              </span>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-3" aria-hidden="true">
            <TeamLogo team={fixture.home} size={38} />
            <span className="text-caption font-bold uppercase tracking-widest text-ink-tertiary">vs</span>
            <TeamLogo team={fixture.away} size={38} />
          </div>
        </div>

        <p className="text-caption leading-relaxed text-ink-tertiary">
          Each confidence score applies only to the market beside it. Scores are estimates, not promises.
        </p>
        {(audit.duplicateRows > 0 || audit.conflictingMarkets.length > 0) && (
          <p role="alert" className="rounded-ds-sm border border-ds-warn/40 bg-gold/10 px-3 py-2 text-caption leading-relaxed text-ink-secondary">
            This published fixture contains {audit.duplicateRows > 0 ? `${audit.duplicateRows} repeated prediction row${audit.duplicateRows === 1 ? "" : "s"}` : "multiple selections for the same market"}.
            {audit.conflictingMarkets.length > 0 && ` Check: ${audit.conflictingMarkets.join(", ")}.`}
            {" "}Nothing has been hidden or removed from the record.
          </p>
        )}
      </header>

      <ol className="divide-y divide-outline-subtle" aria-label={`Predictions for ${fixture.home} v ${fixture.away}`}>
        {picks.map((pick, index) => (
          <li key={`${pick.pick_label}-${pick.market || "market"}-${index}`} className="p-4 sm:p-5">
            <PredictionRow pick={pick} number={index + 1} />
          </li>
        ))}
      </ol>
    </article>
  );
}

function PredictionRow({ pick, number }: { pick: PersonalizedPick; number: number }) {
  const reasons = deriveReasons(pick);
  const { market: marketLabel, selection: selectionLabel } = displayPickTerms(pick);
  const status = statusFor(pick);
  const statusView = statusPresentation(status);

  return (
    <section aria-label={`Prediction ${number}: ${marketLabel || "Market"} — ${selectionLabel}`} className="space-y-3">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {marketLabel && (
              <span className="rounded-full border border-outline-subtle bg-surface-hover px-2.5 py-1 text-caption font-semibold uppercase tracking-widest text-ink-tertiary">
                {marketLabel}
              </span>
            )}
            <span className="rounded-full bg-gradient-brand px-3 py-1 text-body-sm font-bold text-white shadow-glow-brand">
              {selectionLabel}
            </span>
            <span className={`rounded-full border px-2.5 py-1 text-caption font-bold ${statusView.className}`}>
              {statusView.label}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <span
              className="rounded-full border border-gold/40 bg-gold/15 px-2.5 py-1 text-caption font-bold tabular-nums text-ds-warn"
              title={pick.book_odds == null
                ? "Model's own fair price (1 ÷ probability). No bookmaker market available for this league."
                : "Model's fair price, shown next to the bookmaker's."}
            >
              {pick.book_odds == null ? "Fair " : "Model fair "}{pick.fair_odds.toFixed(2)}
            </span>
            {pick.book_odds != null && (
              <span className="rounded-full border border-outline-subtle bg-surface-hover px-2.5 py-1 text-caption font-semibold tabular-nums text-ink-secondary">
                Book {pick.book_odds.toFixed(2)}
              </span>
            )}
            {pick.actual_score && (
              <span className="text-caption font-semibold text-ink-secondary">
                Final score: {pick.home} {pick.actual_score.home}–{pick.actual_score.away} {pick.away}
              </span>
            )}
          </div>
        </div>
        <RadialConfidence value={pick.pick_prob} size={62} stroke={6} showLabel />
      </div>

      {pick.personal_reasons.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {pick.personal_reasons.map((reason, index) => (
            <span
              key={index}
              className="rounded-full border border-ng-green/30 bg-ng-green/12 px-2 py-0.5 text-caption text-ds-accent"
            >
              <span aria-hidden="true">★ </span>{reason}
            </span>
          ))}
        </div>
      )}

      <ActionRow pick={pick} />

      <details className="group/details rounded-ds-md border border-ds-border bg-ds-inset">
        <summary className="flex min-h-11 cursor-pointer select-none items-center justify-between gap-3 px-3 py-3 text-ds-sm font-semibold text-ds-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ds-accent">
          <span>Show prediction details</span>
          <span className="transition-transform duration-ds group-open/details:rotate-180" aria-hidden="true">▾</span>
        </summary>
        <div className="space-y-3 border-t border-ds-border p-3">
          {status === "void" && pick.void_reason && (
            <p className="rounded-ds-sm border border-ds-warn/35 bg-gold/10 px-3 py-2 text-caption text-ink-secondary">
              Void reason: {pick.void_reason}
            </p>
          )}
          <AIInsightPanel reasons={reasons} personalTag={pick.personal_reasons[0]} />
          <div>
            <h4 className="mb-2 text-caption font-semibold uppercase tracking-widest text-ink-tertiary">
              Compare or use this prediction
            </h4>
            <DecisionPanel context={decisionFromPick(pick)} />
          </div>
        </div>
      </details>
    </section>
  );
}
