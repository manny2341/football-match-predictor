"use client";

import { useEffect, useState } from "react";
import { Info, TrendingDown } from "lucide-react";
import { Card, CardHeader } from "@/components/ui/Card";

/**
 * What an accumulator is, and why multi-leg slips lose more often than the
 * per-leg numbers suggest.
 *
 * The builder previously showed total odds and potential payout at 32px in
 * bright green, with hit chance as a small chip in default ink. That hierarchy
 * teaches the wrong lesson: the payout is the least likely outcome on the
 * card, and it was the loudest thing on it.
 *
 * The compounding demo below is arithmetic, not persuasion — 85% five times is
 * 44%, and seeing the chain is what makes it land. The observed figure at the
 * end comes from our own 30-day top-5 backtest artifact, so it is measured,
 * not illustrative. If that file is unavailable the sentence is omitted rather
 * than replaced with a plausible-sounding number.
 */
interface Top5 {
  top_n: number;
  by_confidence?: { days: number; acca_wins: number; acca_rate: number; hit_rate: number };
}

export function AccaExplainer() {
  const [obs, setObs] = useState<Top5 | null>(null);

  useEffect(() => {
    fetch("/data/top5-daily.json", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then(setObs)
      .catch(() => {});
  }, []);

  // 85% is roughly our "safe" leg floor, so the chain reflects a genuinely
  // optimistic slip rather than a strawman.
  const per = 0.85;
  const chain = [1, 2, 3, 4, 5].map((n) => ({ n, p: Math.pow(per, n) }));
  const c = obs?.by_confidence;

  return (
    <Card as="section">
      <CardHeader title="Before you build one" icon={Info} headingLevel="h2" />

      <p className="text-ds-sm text-ds-fg leading-relaxed">
        An <b>accumulator</b> (or &ldquo;acca&rdquo;) combines several separate
        predictions into one bet. The odds multiply together, so the potential
        return grows fast — but <b>every single leg has to be right</b>. One
        wrong leg and the whole slip loses, however well the others did.
      </p>

      <div className="mt-4 rounded-ds-md border border-ds-border bg-ds-inset p-4">
        <div className="flex items-center gap-2 text-ds-xs font-medium uppercase tracking-wide text-ds-subtle">
          <TrendingDown size={13} strokeWidth={2} aria-hidden="true" />
          What compounding does
        </div>
        <p className="mt-2 text-ds-sm text-ds-muted">
          Say every leg is a strong 85% call. Chance all of them land:
        </p>
        <ul className="mt-3 space-y-1.5">
          {chain.map(({ n, p }) => (
            <li key={n} className="flex items-center gap-3">
              <span className="w-16 shrink-0 text-ds-xs text-ds-subtle tabular-nums">
                {n} leg{n === 1 ? "" : "s"}
              </span>
              <span className="flex-1 h-1.5 rounded-ds-full bg-ds-hover overflow-hidden">
                <span
                  className="block h-full bg-ds-accent"
                  style={{ width: `${p * 100}%` }}
                />
              </span>
              <span
                className={`w-12 shrink-0 text-right text-ds-sm font-semibold tabular-nums ${
                  p < 0.5 ? "text-ds-loss" : "text-ds-fg"
                }`}
              >
                {Math.round(p * 100)}%
              </span>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-ds-xs text-ds-subtle">
          Five strong legs is a <b>coin-flip you lose more often than you win</b>, even
          though every individual call looked good.
        </p>
      </div>

      {c && c.days > 0 && (
        <p className="mt-4 text-ds-sm text-ds-muted leading-relaxed">
          <b className="text-ds-fg">What actually happened.</b> Over our last{" "}
          {obs!.top_n}-a-day backtest, individual picks won{" "}
          {(c.hit_rate * 100).toFixed(0)}% of the time — but all {obs!.top_n} landing on
          the same day happened on <b className="text-ds-fg">{c.acca_wins} of {c.days} days</b>{" "}
          ({(c.acca_rate * 100).toFixed(0)}%). That gap is the whole point.
        </p>
      )}

      <p className="mt-4 text-ds-xs text-ds-subtle leading-relaxed">
        Accumulators are the highest-variance way to use these predictions. Longer slips
        pay more precisely because they land less often. Only stake what you can afford
        to lose — 18+, and these are model outputs, not advice.
      </p>
    </Card>
  );
}
