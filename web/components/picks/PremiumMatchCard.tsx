"use client";

import type { PersonalizedPick } from "@/lib/personalize";
import type { Pick } from "@/lib/api";
import { deriveReasons } from "@/lib/reasons";
import { confidenceBand } from "@/lib/trackRecord";
import { formatFixtureDate } from "@/lib/format";
import { KickoffTime } from "@/components/KickoffTime";
import { TeamLogo } from "@/components/TeamLogo";
import { AIInsightPanel } from "./AIInsightPanel";
import { ActionRow, SlipToggle } from "./ActionRow";
import { DecisionPanel } from "@/components/DecisionPanel";
import { PickReading } from "@/components/picks/PickReading";
import { decisionFromPick, decisionHref } from "@/lib/decision";
import { displayPickTerms } from "@/lib/pickLabel";
import { auditGroupedPredictions } from "@/lib/groupPicks";
import Link from "next/link";
import { useState } from "react";
import { ChevronDown, Search } from "lucide-react";

interface Props {
  fixtureId: string;
  picks: PersonalizedPick[];
  rank: number;
  /** One line per prediction, details on tap. For paid lists: at ~480px a
   *  card, Diamond's 40 picks ran to 24 phone screens. */
  compact?: boolean;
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
      return { label: "Won", className: "border-ng-green/35 bg-ng-green/10 text-ds-accent" };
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

export function PremiumMatchCard({ fixtureId, picks, rank, compact = false }: Props) {
  const fixture = picks[0];
  if (!fixture) return null;
  if (compact) return <CompactMatchCard fixtureId={fixtureId} picks={picks} rank={rank} />;

  const fixtureBand = confidenceBand(Math.max(...picks.map((pick) => pick.pick_prob)));
  const headingId = `fixture-${fixtureId.replace(/[^a-zA-Z0-9_-]/g, "-")}`;
  const audit = auditGroupedPredictions(picks);

  return (
    <article
      aria-labelledby={headingId}
      className="picks-match-card group motion-rise relative overflow-hidden rounded-xl border"
      style={{
        animationDelay: `calc(var(--motion-stagger) * ${Math.min(rank - 1, 8)})`,
      }}
    >
      <header className="space-y-3 border-b border-outline-subtle p-4 sm:space-y-4 sm:p-5">
        <div className="flex flex-wrap items-center gap-2 text-caption text-ink-tertiary">
          <span className={`inline-flex h-7 min-w-7 items-center justify-center rounded border px-1 font-display text-body-sm font-bold tabular-nums ${fixtureBand.fg} ${fixtureBand.bg} ${fixtureBand.border}`}>
            #{rank}
          </span>
          <span aria-hidden="true">{fixture.flag}</span>
          <span className="font-medium text-ink-secondary">{fixture.league_name}</span>
          <span className="opacity-40" aria-hidden="true">·</span>
          <span className="rounded border border-outline-subtle bg-surface-hover px-2 py-1 font-semibold text-ink-secondary">
            {fixtureStatus(picks)}
          </span>
          <span className="hidden font-mono text-ds-xs text-ink-muted sm:ml-auto sm:inline">
            Match ID {fixtureId}
          </span>
        </div>

        <div className="grid gap-2 sm:grid-cols-[1fr_auto_1fr] sm:items-center sm:gap-4">
          <div className="flex min-w-0 items-center gap-3 sm:justify-start">
            <TeamLogo team={fixture.home} size={40} />
            <div className="min-w-0">
              <p className="hidden text-caption uppercase tracking-widest text-ink-tertiary sm:block">Home</p>
              <p className="truncate font-display text-h3 font-bold text-ink-primary">{fixture.home}</p>
            </div>
          </div>
          <div className="hidden text-center sm:block">
            <span className="text-caption font-bold uppercase tracking-widest text-ink-muted">vs</span>
          </div>
          <div className="flex min-w-0 items-center gap-3 sm:flex-row-reverse sm:justify-start sm:text-right">
            <TeamLogo team={fixture.away} size={40} />
            <div className="min-w-0">
              <p className="hidden text-caption uppercase tracking-widest text-ink-tertiary sm:block">Away</p>
              <p className="truncate font-display text-h3 font-bold text-ink-primary">{fixture.away}</p>
            </div>
          </div>
          <div className="sm:col-span-3 sm:text-center">
            <h3
              id={headingId}
              aria-label={`${fixture.home} v ${fixture.away}`}
              className="sr-only"
            >
              {fixture.home} v {fixture.away}
            </h3>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-caption text-ink-secondary sm:justify-center">
              <span>
                Kickoff · <KickoffTime value={fixture.date} precision={fixture.kickoff_precision} show="full" fallback="time unavailable" />
              </span>
              {picks.length > 1 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{picks.length} predictions</span>
                </>
              )}
            </div>
            {/* One Analyse for the match: each prediction row had its own,
                three identical links on a three-prediction card. */}
            {picks.length > 1 && (
              <AnalyseLink pick={fixture} className="mt-2" />
            )}
          </div>
        </div>

        {(audit.duplicateRows > 0 || audit.conflictingMarkets.length > 0) && (
          <p role="alert" className="rounded-ds-sm border border-ds-warn/40 bg-gold/10 px-3 py-2 text-caption leading-relaxed text-ink-secondary">
            This published fixture contains {audit.duplicateRows > 0 ? `${audit.duplicateRows} repeated prediction row${audit.duplicateRows === 1 ? "" : "s"}` : "multiple selections for the same market"}.
            {audit.conflictingMarkets.length > 0 && ` Check: ${audit.conflictingMarkets.join(", ")}.`}
            {" "}Nothing has been hidden or removed from the record.
          </p>
        )}
      </header>

      {/* Rows are separated by a rule, not a bordered box inside the card:
          six nested borders made every layer compete with the pick. */}
      <ol className="divide-y divide-outline-subtle" aria-label={`Predictions for ${fixture.home} v ${fixture.away}`}>
        {picks.map((pick, index) => (
          <li key={`${pick.pick_label}-${pick.market || "market"}-${index}`} className="p-4 sm:p-5">
            <PredictionRow pick={pick} number={index + 1} showAnalyse={picks.length === 1} />
          </li>
        ))}
      </ol>

      {/* Once per list, on the first card, and after its predictions: in the
          header it pushed pick #1's selection under the phone's tab bar. */}
      {rank === 1 && (
        <p className="px-4 pb-4 text-caption leading-relaxed text-ink-tertiary sm:px-5">
          Each estimated chance applies only to the prediction beside it. These estimates are not promises.
        </p>
      )}

      {/* "Make my own prediction" lived here and went where each row's
          Analyse match button already goes. */}
      <footer className="hidden border-t border-outline-subtle px-4 py-3 text-caption text-ink-tertiary sm:block">
        Published before kickoff · Every result remains on the track record.
      </footer>
    </article>
  );
}

function AnalyseLink({ pick, className = "" }: { pick: Pick; className?: string }) {
  return (
    <Link
      href={decisionHref("/predict", decisionFromPick(pick))}
      className={`inline-flex min-h-11 items-center gap-1 text-caption font-semibold text-ds-accent hover:underline ${className}`}
      aria-label={`Analyse ${pick.home} v ${pick.away} yourself`}
    >
      <Search size={15} aria-hidden="true" />
      Analyse this match
    </Link>
  );
}

function CompactMatchCard({ fixtureId, picks, rank }: Omit<Props, "compact">) {
  const fixture = picks[0];
  const headingId = `fixture-${fixtureId.replace(/[^a-zA-Z0-9_-]/g, "-")}`;
  return (
    <article aria-labelledby={headingId} className="picks-match-card picks-match-card--compact rounded-xl border">
      <header className="flex items-start justify-between gap-3 px-4 pt-3">
        <div className="min-w-0">
          <p className="text-caption text-ink-tertiary">
            <span className="font-bold tabular-nums text-ds-accent">#{rank}</span>
            <span aria-hidden="true"> · {fixture.flag}</span> {fixture.league_name}
            {" · "}<time dateTime={fixture.date || undefined}>{formatFixtureDate(fixture.date)}</time>
          </p>
          <h3 id={headingId} className="font-display text-body font-bold leading-snug text-ink-primary [overflow-wrap:anywhere]">
            {fixture.home} v {fixture.away}
          </h3>
        </div>
        <AnalyseLink pick={fixture} className="-mt-1 shrink-0" />
      </header>
      <ol className="divide-y divide-outline-subtle" aria-label={`Predictions for ${fixture.home} v ${fixture.away}`}>
        {picks.map((pick, index) => (
          <li key={`${pick.pick_label}-${pick.market || "market"}-${index}`}>
            <CompactPredictionRow pick={pick} />
          </li>
        ))}
      </ol>
    </article>
  );
}

function CompactPredictionRow({ pick }: { pick: PersonalizedPick }) {
  const [open, setOpen] = useState(false);
  const { market: marketLabel, selection: selectionLabel } = displayPickTerms(pick);
  const status = statusFor(pick);
  const statusView = statusPresentation(status);
  const detailsId = `details-${pick.league}-${pick.home}-${pick.pick_label}`.replace(/[^a-zA-Z0-9_-]/g, "-");
  return (
    <div className="px-4 py-3">
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-[10px] font-semibold uppercase tracking-widest text-ink-tertiary">{marketLabel || "Market"}</p>
          <p className="font-display text-body-sm font-bold leading-snug text-ds-accent">{selectionLabel}</p>
          <p className="mt-0.5 text-caption tabular-nums text-ink-secondary">
            {"fair "}{pick.fair_odds.toFixed(2)}
            {pick.book_odds != null ? ` · book ${pick.book_odds.toFixed(2)}` : ""}
            {status !== "pending" && (
              <span className={`ml-2 rounded border px-1 py-0.5 font-bold ${statusView.className}`}>{statusView.label}</span>
            )}
          </p>
          <PickReading probability={pick.pick_prob} fairOdds={pick.fair_odds} compact className="mt-0.5" />
        </div>
        <ChanceBadge probability={pick.pick_prob} />
        <SlipToggle pick={pick} compact />
      </div>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-controls={detailsId}
        className="mt-1 inline-flex min-h-11 items-center gap-1 text-caption font-semibold text-ink-secondary hover:text-ink-primary"
      >
        {open ? "Hide details" : "Details"}
        <ChevronDown size={14} className={`transition-transform duration-ds ${open ? "rotate-180" : ""}`} aria-hidden="true" />
      </button>
      {open && (
        <div id={detailsId} className="space-y-3 pt-1">
          <PredictionExtras pick={pick} showAnalyse={false} showSlip={false} />
        </div>
      )}
    </div>
  );
}

/** The model's chance for one prediction, big and coloured by band. In the
 *  compact list it was a small unlabelled "68%" inside a line of text, and
 *  the owner asked for the confidence to be visible (14 Dec 2026). This is
 *  pick_prob, the graded figure; the API's `confidence` field is a ranking
 *  score (chance x market weight x date boost), not a percentage. */
function ChanceBadge({ probability }: { probability: number }) {
  const band = confidenceBand(probability);
  const pct = Math.round(probability * 100);
  return (
    <div
      role="img"
      aria-label={`${pct}% estimated chance (${band.label})`}
      className={`flex min-w-16 shrink-0 flex-col items-center rounded-md border px-2 py-1.5 ${band.bg} ${band.border}`}
    >
      <span className={`font-display text-h3 font-bold leading-none tabular-nums ${band.fg}`}>{pct}%</span>
      <span className="mt-1 text-[10px] font-semibold uppercase tracking-wide text-ink-secondary">{band.label}</span>
    </div>
  );
}

function PredictionRow({ pick, number, showAnalyse = true }: { pick: PersonalizedPick; number: number; showAnalyse?: boolean }) {
  const { market: marketLabel, selection: selectionLabel } = displayPickTerms(pick);
  const status = statusFor(pick);
  const statusView = statusPresentation(status);
  const band = confidenceBand(pick.pick_prob);

  return (
    <section aria-label={`Prediction ${number}: ${marketLabel || "Market"} — ${selectionLabel}`} className="space-y-3">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-[minmax(11rem,1.35fr)_minmax(9rem,1fr)_8rem_auto] lg:items-center">
        <div className="col-span-2 min-w-0 sm:col-span-1">
          <p className="text-[10px] font-semibold uppercase tracking-widest text-ink-tertiary">{marketLabel || "Market"}</p>
          <p className="mt-1 font-display text-body font-bold text-ds-accent">{selectionLabel}</p>
        </div>
        <div className="col-span-2 min-w-0 sm:col-span-1">
          <div className="flex items-center justify-between gap-2 text-caption">
            <span className="text-ink-tertiary">Estimated chance</span>
            <span className="flex items-center gap-2">
              <span className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${band.fg} ${band.bg} ${band.border}`}>{band.label}</span>
              <strong className="font-display text-body font-bold tabular-nums text-ink-primary">{Math.round(pick.pick_prob * 100)}%</strong>
            </span>
          </div>
          <div className="mt-2 h-1.5 overflow-hidden rounded-sm bg-outline-subtle" role="img" aria-label={`${Math.round(pick.pick_prob * 100)}% estimated chance`}>
            <div className="h-full bg-ds-accent" style={{ width: `${Math.max(0, Math.min(100, pick.pick_prob * 100))}%` }} />
          </div>
        </div>
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-widest text-ink-tertiary">Fair odds</p>
          <p
            className="mt-1 font-display text-body font-bold tabular-nums text-ink-primary"
            title={pick.book_odds == null
              ? "Model's own fair price (1 ÷ probability). No bookmaker market available for this league."
              : "Model's fair price, shown next to the bookmaker's."}
          >
            {pick.fair_odds.toFixed(2)}
          </p>
          {pick.book_odds != null ? <p className="text-caption text-ink-tertiary">Book {pick.book_odds.toFixed(2)}</p> : null}
        </div>
        <span className={`w-fit self-center justify-self-end rounded border px-2 py-1 text-caption font-bold sm:justify-self-start ${statusView.className}`}>
          {statusView.label}
        </span>
      </div>

      <PickReading probability={pick.pick_prob} fairOdds={pick.fair_odds} />

      <PredictionExtras pick={pick} showAnalyse={showAnalyse} />
    </section>
  );
}

/** Everything under a prediction's headline figures: the result, why it was
 *  picked, the actions and the full reasoning. */
function PredictionExtras({ pick, showAnalyse = true, showSlip = true }: { pick: PersonalizedPick; showAnalyse?: boolean; showSlip?: boolean }) {
  const reasons = deriveReasons(pick);
  const status = statusFor(pick);
  return (
    <>
      {pick.actual_score ? (
        <p className="text-caption font-semibold text-ink-secondary">
          Final score: {pick.home} {pick.actual_score.home}–{pick.actual_score.away} {pick.away}
        </p>
      ) : null}

      {pick.personal_reasons.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {pick.personal_reasons.map((reason, index) => (
            <span key={index} className="text-caption text-ds-accent">
              <span aria-hidden="true">★ </span>{reason}
            </span>
          ))}
        </div>
      )}

      <ActionRow pick={pick} showAnalyse={showAnalyse} showSlip={showSlip} />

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
    </>
  );
}
