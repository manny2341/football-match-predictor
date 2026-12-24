"use client";

import type { Fixture, Prediction } from "@/lib/api";
import { Card, CardHeader } from "@/components/ui/Card";
import { kickoff } from "@/components/predict/FixturePicker";
import { Target } from "lucide-react";

/**
 * The prediction itself, stated unambiguously.
 *
 * Design notes, all of them corrections to the previous screen:
 *  · The outcome is named in words ("Draw most likely, 43%") before any bar or
 *    number. A 43/31/26 split shown only as three bars leaves the reader to
 *    infer the call.
 *  · All three probabilities are always visible. Showing only the favourite
 *    hides that the model is close to a coin-flip on many fixtures.
 *  · The most likely SCORELINE is shown with its own probability, because
 *    "1-1" at 14% is routinely misread as a confident forecast.
 *  · Model fair odds are labelled as such and never presented as a price you
 *    can get. Where the fixture carries real book odds they sit beside them,
 *    clearly attributed; where it doesn't, that row is absent.
 */
const pct = (v: number, precision = 0) => `${(v * 100).toFixed(precision)}%`;

function OutcomeBar({
  h,
  d,
  a,
  home,
  away,
  precision = 0,
}: {
  h: number;
  d: number;
  a: number;
  home: string;
  away: string;
  precision?: number;
}) {
  const seg = [
    { k: "h", v: h, label: `${home} win`, cls: "bg-ds-accent" },
    { k: "d", v: d, label: "Draw", cls: "bg-ds-push" },
    { k: "a", v: a, label: `${away} win`, cls: "bg-ds-info" },
  ];
  return (
    <div>
      <div
        className="flex h-2.5 rounded-ds-full overflow-hidden bg-ds-inset"
        role="img"
        aria-label={`${home} win ${pct(h, precision)}, draw ${pct(d, precision)}, ${away} win ${pct(a, precision)}`}
      >
        {seg.map((s) => (
          <div key={s.k} className={s.cls} style={{ width: `${s.v * 100}%` }} />
        ))}
      </div>
      <dl className="mt-3 grid grid-cols-3 gap-2">
        {seg.map((s) => (
          // Wraps, never cut ("Aston Villa w"); the percentages stay level.
          <div key={s.k} className="flex min-w-0 flex-col justify-between">
            <dt className="relative pl-3.5 text-ds-xs leading-snug text-ds-subtle [overflow-wrap:anywhere]">
              <span className={`absolute left-0 top-1 w-2 h-2 rounded-ds-sm ${s.cls}`} aria-hidden="true" />
              {s.label}
            </dt>
            <dd className="mt-0.5 text-ds-lg font-bold tabular-nums text-ds-fg">{pct(s.v, precision)}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

export function PredictionDisplay({
  fixture,
  leagueName,
  pred,
}: {
  /** Absent in leagues with no published schedule, where the user names the
   *  pairing instead of picking a scheduled match — so there is no kick-off
   *  time to state. */
  fixture?: Fixture | null;
  leagueName: string;
  pred: Prediction;
}) {
  const k = fixture ? kickoff(fixture.date) : null;
  const outcomes: [string, number][] = [
    [`${pred.home} to win`, pred.p_home],
    ["Draw", pred.p_draw],
    [`${pred.away} to win`, pred.p_away],
  ];
  const [topLabel, topProb] = outcomes.reduce((a, b) => (b[1] > a[1] ? b : a));
  const isInternational = pred.model_kind === "international_elo";
  const rankedOutcomes = [...outcomes].sort((a, b) => b[1] - a[1]);
  const leadPoints = (rankedOutcomes[0][1] - rankedOutcomes[1][1]) * 100;
  // International football is noisier than league football, and a rounded
  // 36–28–36 must not be turned into a confident Spain call just because the
  // hidden decimals are 36.28 and 35.72. This changes the presentation only;
  // the probabilities and fair odds remain the model's exact output.
  const isCloseInternational = isInternational && leadPoints <= 2;
  const probabilityPrecision = isInternational ? 1 : 0;
  // Absent on each Elo-only path: there is no Poisson model behind it, so
  // there is no scoreline distribution and no expected goals to quote.
  const score = pred.most_likely_score;
  const scoreProb = score
    ? pred.top_scores?.find((s) => s.h === score.home && s.a === score.away)?.p
    : undefined;

  return (
    <Card as="section">
      <CardHeader
        title="Model prediction"
        icon={Target}
        meta={pred.calibrated ? "calibrated" : undefined}
        headingLevel="h2"
      />

      {/* Restate the fixture in full. The sticky bar can scroll under a
          browser chrome on mobile, and this block is what gets screenshotted
          and shared — it has to stand alone. */}
      <p className="text-ds-xs text-ds-subtle">
        {leagueName}
        {k ? <> · {k.full}{k.time === "TBC" ? "" : " kick-off"}</> : <> · no scheduled date</>}
      </p>
      <h3 className="mt-0.5 text-ds-lg font-semibold text-ds-fg">
        {pred.home} <span className="text-ds-subtle font-normal">v</span> {pred.away}
      </h3>

      {isInternational && pred.model_status !== "ready" ? (
        <div
          role="note"
          className="mt-4 rounded-ds-md border border-ds-warn/40 bg-ds-warn/10 p-3 text-ds-xs leading-relaxed text-ds-subtle"
        >
          <strong className="text-ds-fg">International model under validation.</strong>{" "}
          {pred.model_warning ?? (
            "These estimates are excluded from AI Picks and accumulators until the replacement passes its launch checks."
          )}
        </div>
      ) : null}

      {isInternational && pred.neutral_site ? (
        <p className="mt-2 text-ds-xs text-ds-subtle">
          Neutral venue: no home advantage is included in these probabilities.
        </p>
      ) : null}

      <div className="mt-4 rounded-ds-md border border-ds-border bg-ds-inset p-4">
        <div className="text-ds-xs font-medium uppercase tracking-wide text-ds-subtle">
          {isCloseInternational ? "Too close to call" : "Most likely outcome"}
        </div>
        <div className="mt-1 flex items-baseline gap-2 flex-wrap">
          <span className="text-ds-xl font-bold text-ds-fg">
            {isCloseInternational ? `Slight lean: ${topLabel}` : topLabel}
          </span>
          <span className="text-ds-lg font-bold tabular-nums text-ds-accent">
            {pct(topProb, probabilityPrecision)}
          </span>
        </div>
        <p className="mt-2 text-ds-xs text-ds-subtle">
          {isCloseInternational ? (
            <>The leading outcome is ahead by only <b>{leadPoints.toFixed(1)} percentage points</b>.</>
          ) : (
            <>
              {/* Spelling out the complement is the single most useful sentence on
                  this screen: it converts a percentage into an expectation. */}
              That means it does <b>not</b> happen roughly {Math.round((1 - topProb) * 100)} times in 100.
            </>
          )}
        </p>
      </div>

      <div className="mt-4">
        <OutcomeBar
          h={pred.p_home}
          d={pred.p_draw}
          a={pred.p_away}
          home={pred.home}
          away={pred.away}
          precision={probabilityPrecision}
        />
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        {/* No Poisson model behind an Elo-only fixture, so no scoreline and no
            expected goals. Saying which part of the model does not apply is
            more useful than an empty card. */}
        <div className="rounded-ds-md border border-ds-border p-3">
          <div className="text-ds-xs font-medium uppercase tracking-wide text-ds-subtle">
            {score ? "Most likely scoreline" : "Scoreline coverage"}
          </div>
          {score ? (
            <>
              <div className="mt-1 flex items-baseline gap-2">
                <span className="text-ds-lg font-bold tabular-nums text-ds-fg">
                  {score.home}–{score.away}
                </span>
                {scoreProb !== undefined && (
                  <span className="text-ds-xs text-ds-subtle tabular-nums">{pct(scoreProb)} likely</span>
                )}
              </div>
              {pred.lambda_home != null && pred.lambda_away != null && (
                <div className="mt-1 text-ds-xs text-ds-subtle tabular-nums">
                  Expected goals {pred.lambda_home.toFixed(2)} – {pred.lambda_away.toFixed(2)}
                </div>
              )}
            </>
          ) : isInternational ? (
            <p className="mt-1 text-ds-xs text-ds-subtle leading-relaxed">
              Not modelled for national-team fixtures. These probabilities use
              a separate national-team Elo model and price the match result,
              not the scoreline or goals markets.
            </p>
          ) : (
            <p className="mt-1 text-ds-xs text-ds-subtle leading-relaxed">
              Not modelled for European ties. The two clubs are compared on
              league-adjusted strength, which prices the result but not the
              score.
            </p>
          )}
        </div>

        <div className="rounded-ds-md border border-ds-border p-3">
          <div className="text-ds-xs font-medium uppercase tracking-wide text-ds-subtle">
            Model fair odds
          </div>
          {/* Three bare numbers left the reader to guess which was which. */}
          <dl className="mt-1 grid grid-cols-3 gap-2">
            {([[pred.home, pred.odds_home], ["Draw", pred.odds_draw], [pred.away, pred.odds_away]] as [string, number][])
              .map(([name, odds], i) => (
                <div key={i} className="flex min-w-0 flex-col justify-between">
                  <dt className="text-ds-xs leading-snug text-ds-subtle [overflow-wrap:anywhere]">{name}</dt>
                  <dd className="text-ds-sm font-semibold tabular-nums text-ds-fg">{odds.toFixed(2)}</dd>
                </div>
              ))}
          </dl>
          {fixture?.book_home && fixture.book_draw && fixture.book_away ? (
            <>
              <div className="mt-2 text-ds-xs text-ds-subtle">Bookmaker close</div>
              <div className="mt-0.5 grid grid-cols-3 gap-2 text-ds-sm tabular-nums text-ds-muted">
                <span>{fixture.book_home.toFixed(2)}</span>
                <span>{fixture.book_draw.toFixed(2)}</span>
                <span>{fixture.book_away.toFixed(2)}</span>
              </div>
            </>
          ) : (
            <div className="mt-2 text-ds-xs text-ds-subtle">
              {fixture
                ? "No bookmaker price in our feed for this fixture."
                : "No bookmaker price — this pairing isn't a scheduled fixture."}
            </div>
          )}
          <p className="mt-2 text-ds-xs text-ds-subtle">
            Fair odds are 1 ÷ probability. They are not a price you can bet at.
            {isInternational && (
              <> They use the exact probabilities, even when displayed percentages look equal after rounding.</>
            )}
          </p>
        </div>
      </div>
    </Card>
  );
}
