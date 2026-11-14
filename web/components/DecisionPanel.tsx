"use client";

import Link from "next/link";
import { useId, useMemo, useState } from "react";
import { Calculator, ClipboardList, Layers3, ListPlus, Search } from "lucide-react";
import { AskCoachButton } from "@/components/AskCoachButton";
import { Input } from "@/components/ui";
import { decisionHref, type DecisionContext, type DecisionOutcome } from "@/lib/decision";
import { addToSlip, slipMatchKey } from "@/lib/predictorSlip";

const oddsText = (odds?: number) => (odds && odds > 1 ? odds.toFixed(2) : "");

function parseOdds(text: string): number | null {
  const odds = Number(text);
  return text !== "" && Number.isFinite(odds) && odds > 1 && odds <= 10_000 ? odds : null;
}

/** Bookmaker implied probability and the model's edge over it, or the reason there is none. */
function PriceCheck({ text, probability }: { text: string; probability: number }) {
  const odds = parseOdds(text);
  if (!text) return <span className="text-ds-subtle">Enter the price offered by your bookmaker.</span>;
  if (odds == null) return <span role="alert" className="text-danger">Enter decimal odds between 1.01 and 10,000.</span>;
  const implied = 1 / odds;
  const edge = probability - implied;
  return (
    <>
      <span className="text-ds-subtle">Bookmaker implied probability {(implied * 100).toFixed(1)}% · </span>
      <b className={edge > 0 ? "text-ds-accent" : edge < 0 ? "text-danger" : "text-ds-muted"}>
        {edge > 0 ? "+" : ""}{(edge * 100).toFixed(1)} percentage-point model edge
      </b>
    </>
  );
}

export function DecisionPanel({ context }: { context: DecisionContext }) {
  const oddsId = useId();
  // A market with every outcome priced (the match predictor's 1X2) gets one
  // odds box per outcome, so the underdog and the draw can be checked too.
  // Anything else is a single selection and keeps its single box.
  const outcomes: DecisionOutcome[] = useMemo(() => {
    if (context.outcomes && context.outcomes.length > 1) return context.outcomes;
    if (context.probability == null || context.fairOdds == null) return [];
    return [{
      label: context.pickLabel || "pick",
      selection: context.selection || "This selection",
      probability: context.probability,
      fairOdds: context.fairOdds,
      bookmakerOdds: context.bookmakerOdds,
    }];
  }, [context]);
  const multi = outcomes.length > 1;

  const [entered, setEntered] = useState<Record<string, string>>(() =>
    Object.fromEntries(outcomes.map((row) => [row.label, oddsText(row.bookmakerOdds)])),
  );
  const [chosenLabel, setChosenLabel] = useState(
    outcomes.some((row) => row.label === context.pickLabel) ? context.pickLabel : outcomes[0]?.label,
  );
  const chosen = outcomes.find((row) => row.label === chosenLabel) ?? outcomes[0];
  const chosenOdds = chosen ? parseOdds(entered[chosen.label] ?? "") : null;

  // The outcome the user picked is what travels to the other tools.
  const pricedContext: DecisionContext = useMemo(() => {
    const base = chosen && multi
      ? {
          ...context,
          selection: chosen.selection,
          pickLabel: chosen.label,
          probability: chosen.probability,
          fairOdds: chosen.fairOdds,
          bookmakerOdds: undefined,
        }
      : context;
    return chosenOdds != null ? { ...base, bookmakerOdds: chosenOdds } : base;
  }, [chosen, chosenOdds, context, multi]);
  const anyPriced = outcomes.some((row) => parseOdds(entered[row.label] ?? "") != null);

  const linkClass = "inline-flex min-h-11 items-center gap-2 rounded-ds-md border border-ds-border-strong px-3 text-ds-sm font-medium text-ds-fg transition-colors hover:border-ds-accent hover:bg-ds-hover";

  return (
    <section className="rounded-ds-lg border border-ds-border bg-ds-raised p-4" aria-labelledby={`${oddsId}-title`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id={`${oddsId}-title`} className="text-ds-base font-semibold text-ds-fg">
            Take this decision further
          </h2>
          <p className="mt-1 text-ds-xs text-ds-subtle">
            {multi
              ? "Enter your bookmaker's odds for any outcome, choose the one you want, then carry it into another BankerAI tool."
              : "Compare the price you can actually get, then carry this exact selection into another BankerAI tool."}
          </p>
        </div>
        {/* With several outcomes each row already shows its own figures. */}
        {!multi && pricedContext.probability != null && pricedContext.fairOdds != null && (
          <div className="text-right text-ds-xs tabular-nums">
            <div className="text-ds-subtle">
              Model {(pricedContext.probability * 100).toFixed(context.closeCallLeadPoints != null ? 1 : 0)}%
            </div>
            <div className="font-semibold text-ds-accent">Fair odds {pricedContext.fairOdds.toFixed(2)}</div>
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

      {multi ? (
        // One row per outcome with the price box beside it. Each used to be a
        // stacked card repeating "Enter the price offered by your bookmaker",
        // and the three together took a full phone screen.
        <fieldset className="mt-4 space-y-2">
          <legend className="mb-1 text-ds-xs font-medium text-ds-muted">
            Your bookmaker&apos;s decimal odds (optional)
          </legend>
          {outcomes.map((row) => {
            const inputId = `${oddsId}-${row.label}`;
            const selected = row.label === chosen?.label;
            const text = entered[row.label] ?? "";
            return (
              <div
                key={row.label}
                className={`grid grid-cols-[minmax(0,1fr)_96px] items-center gap-x-3 gap-y-1 rounded-ds-md border px-3 py-2 ${
                  selected ? "border-ds-accent bg-ds-inset" : "border-ds-border"
                }`}
              >
                <label className="flex min-h-11 cursor-pointer items-center gap-2 text-ds-sm">
                  <input
                    type="radio"
                    name={`${oddsId}-choice`}
                    value={row.label}
                    checked={selected}
                    onChange={() => setChosenLabel(row.label)}
                    className="h-4 w-4 shrink-0 accent-ds-accent"
                  />
                  <span className="min-w-0">
                    <span className="block font-medium text-ds-fg">{row.selection}</span>
                    <span className="block text-ds-xs tabular-nums text-ds-subtle">
                      Model {(row.probability * 100).toFixed(1)}% · fair {row.fairOdds.toFixed(2)}
                    </span>
                  </span>
                </label>
                <Input
                  id={inputId}
                  aria-label={`Bookmaker odds for ${row.selection}`}
                  type="number"
                  inputMode="decimal"
                  min={1.01}
                  max={10_000}
                  step={0.01}
                  value={entered[row.label] ?? ""}
                  onChange={(event) => setEntered((prev) => ({ ...prev, [row.label]: event.target.value }))}
                  onFocus={() => setChosenLabel(row.label)}
                  placeholder="e.g. 2.10"
                  invalid={text !== "" && parseOdds(text) == null}
                />
                {text !== "" && (
                  <div className="col-span-2 text-ds-xs tabular-nums">
                    <PriceCheck text={text} probability={row.probability} />
                  </div>
                )}
              </div>
            );
          })}
        </fieldset>
      ) : chosen && (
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
              value={entered[chosen.label] ?? ""}
              onChange={(event) => setEntered((prev) => ({ ...prev, [chosen.label]: event.target.value }))}
              placeholder="e.g. 2.10"
              invalid={(entered[chosen.label] ?? "") !== "" && chosenOdds == null}
            />
          </div>
          <div className="rounded-ds-md border border-ds-border bg-ds-inset px-3 py-2 text-ds-sm">
            <PriceCheck text={entered[chosen.label] ?? ""} probability={chosen.probability} />
          </div>
        </div>
      )}

      <div className="mt-4 flex flex-wrap gap-2">
        {/* The predictor's own slip: any outcome, not only audited picks. */}
        {context.source === "predictor" && chosen && (
          <button
            type="button"
            onClick={() => addToSlip({
              matchKey: slipMatchKey(context),
              fixture_id: context.fixture_id,
              league: context.league,
              leagueName: context.leagueName,
              date: context.date,
              home: context.home,
              away: context.away,
              market: context.market || "1X2",
              selection: chosen.selection,
              probability: chosen.probability,
              fairOdds: chosen.fairOdds,
              bookmakerOdds: chosenOdds ?? undefined,
            })}
            className="inline-flex min-h-11 items-center gap-2 rounded-ds-md bg-ds-accent px-3 text-ds-sm font-semibold text-ds-accent-fg transition-[filter] hover:brightness-110"
          >
            <ListPlus size={16} aria-hidden="true" /> Add to my slip
          </button>
        )}
        {context.source !== "predictor" && (
          <Link href={decisionHref("/predict", pricedContext)} className={linkClass}>
            <Search size={16} aria-hidden="true" /> Predict match
          </Link>
        )}
        {/* On the predictor, Add to my slip already builds the accumulator;
            a second "Add to accumulator" beside it did nearly the same. */}
        {context.source !== "accumulator" && context.source !== "predictor" && (
          <Link href={decisionHref("/accumulator", pricedContext)} className={linkClass}>
            <Layers3 size={16} aria-hidden="true" /> Add to accumulator
          </Link>
        )}
        {context.source !== "tracker" && (
          <Link href={decisionHref("/tracker", pricedContext)} className={linkClass}>
            <ClipboardList size={16} aria-hidden="true" /> Track this selection
          </Link>
        )}
        {/* Secondary, like Track: the filled Coach button outranked the slip. */}
        <AskCoachButton
          variant="compact"
          matchContext={{
            league: context.league,
            home: context.home,
            away: context.away,
            kickoff: context.date,
            market: context.market,
            pickLabel: pricedContext.selection,
            pickProb: pricedContext.probability,
          }}
        />
      </div>
      {anyPriced && (
        <p className="mt-3 flex items-start gap-2 text-ds-xs text-ds-subtle">
          <Calculator size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
          Edge is a comparison between the model and the price you entered, not a guarantee of an outcome.
        </p>
      )}
    </section>
  );
}
