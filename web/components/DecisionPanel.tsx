"use client";

import Link from "next/link";
import { useId, useMemo, useState } from "react";
import { Calculator, ClipboardList, Layers3, Search } from "lucide-react";
import { AskCoachButton } from "@/components/AskCoachButton";
import { Input } from "@/components/ui";
import { decisionHref, type DecisionContext } from "@/lib/decision";

export function DecisionPanel({ context }: { context: DecisionContext }) {
  const oddsId = useId();
  const [oddsText, setOddsText] = useState(
    context.bookmakerOdds && context.bookmakerOdds > 1 ? context.bookmakerOdds.toFixed(2) : "",
  );
  const bookmakerOdds = Number(oddsText);
  const validOdds = Number.isFinite(bookmakerOdds) && bookmakerOdds > 1 && bookmakerOdds <= 10_000;
  const pricedContext = useMemo(
    () => validOdds ? { ...context, bookmakerOdds } : context,
    [bookmakerOdds, context, validOdds],
  );
  const implied = validOdds ? 1 / bookmakerOdds : null;
  const edge = implied != null && context.probability != null
    ? context.probability - implied
    : null;

  const linkClass = "inline-flex min-h-11 items-center gap-2 rounded-ds-md border border-ds-border-strong px-3 text-ds-sm font-medium text-ds-fg transition-colors hover:border-ds-accent hover:bg-ds-hover";

  return (
    <section className="rounded-ds-lg border border-ds-border bg-ds-raised p-4" aria-labelledby={`${oddsId}-title`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id={`${oddsId}-title`} className="text-ds-base font-semibold text-ds-fg">
            Take this decision further
          </h2>
          <p className="mt-1 text-ds-xs text-ds-subtle">
            Compare the price you can actually get, then carry this exact selection into another BankerAI tool.
          </p>
        </div>
        {context.probability != null && context.fairOdds != null && (
          <div className="text-right text-ds-xs tabular-nums">
            <div className="text-ds-subtle">
              Model {(context.probability * 100).toFixed(context.closeCallLeadPoints != null ? 1 : 0)}%
            </div>
            <div className="font-semibold text-ds-accent">Fair odds {context.fairOdds.toFixed(2)}</div>
          </div>
        )}
      </div>

      {context.closeCallLeadPoints != null && (
        <p className="mt-3 rounded-ds-md border border-ds-border bg-ds-inset px-3 py-2 text-ds-xs text-ds-muted">
          <b className="text-ds-fg">Close call.</b> The leading outcome is ahead
          by only {context.closeCallLeadPoints.toFixed(1)} percentage points.
          Treat it as a comparison, not a strong pick.
        </p>
      )}

      {context.probability != null && (
        <div className="mt-4 grid gap-3 sm:grid-cols-[minmax(0,220px)_1fr] sm:items-end">
          <div>
            <label htmlFor={oddsId} className="mb-1 block text-ds-xs font-medium text-ds-muted">
              Your bookmaker&apos;s decimal odds
            </label>
            <Input
              id={oddsId}
              type="number"
              inputMode="decimal"
              min={1.01}
              max={10_000}
              step={0.01}
              value={oddsText}
              onChange={(event) => setOddsText(event.target.value)}
              placeholder="e.g. 2.10"
              invalid={oddsText !== "" && !validOdds}
            />
          </div>
          <div className="rounded-ds-md border border-ds-border bg-ds-inset px-3 py-2 text-ds-sm">
            {!oddsText && <span className="text-ds-subtle">Enter the price offered by your bookmaker.</span>}
            {oddsText && !validOdds && <span role="alert" className="text-danger">Enter decimal odds between 1.01 and 10,000.</span>}
            {edge != null && (
              <>
                <span className="text-ds-subtle">Bookmaker implied probability {((implied || 0) * 100).toFixed(1)}% · </span>
                <b className={edge > 0 ? "text-ds-accent" : edge < 0 ? "text-danger" : "text-ds-muted"}>
                  {edge > 0 ? "+" : ""}{(edge * 100).toFixed(1)} percentage-point model edge
                </b>
              </>
            )}
          </div>
        </div>
      )}

      <div className="mt-4 flex flex-wrap gap-2">
        {context.source !== "predictor" && (
          <Link href={decisionHref("/predict", pricedContext)} className={linkClass}>
            <Search size={16} aria-hidden="true" /> Predict match
          </Link>
        )}
        {context.source !== "accumulator" && (
          <Link href={decisionHref("/accumulator", pricedContext)} className={linkClass}>
            <Layers3 size={16} aria-hidden="true" /> Add to accumulator
          </Link>
        )}
        {context.source !== "tracker" && (
          <Link href={decisionHref("/tracker", pricedContext)} className={linkClass}>
            <ClipboardList size={16} aria-hidden="true" /> Track this selection
          </Link>
        )}
        <AskCoachButton
          variant="full"
          matchContext={{
            league: context.league,
            home: context.home,
            away: context.away,
            kickoff: context.date,
            market: context.market,
            pickLabel: context.selection,
            pickProb: context.probability,
          }}
        />
      </div>
      {edge != null && (
        <p className="mt-3 flex items-start gap-1.5 text-ds-xs text-ds-subtle">
          <Calculator size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
          Edge is a comparison between the model and the price you entered, not a guarantee of an outcome.
        </p>
      )}
    </section>
  );
}
