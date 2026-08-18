"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { track } from "@vercel/analytics";
import { api, type Pick } from "@/lib/api";
import { PremiumMatchCard } from "@/components/picks/PremiumMatchCard";
import { personalizePicks } from "@/lib/personalize";
import { loadPreferences } from "@/lib/preferences";

/**
 * A real, already-published prediction, shown before the visitor does anything.
 *
 * The brief for the prediction-first homepage says a visitor should see a
 * prediction without registering, without navigating and without reading. The
 * predictor alone does not achieve that: it opens as an empty form — pick a
 * competition, pick two teams — which is admin, not product.
 *
 * Running one automatically would solve the display problem and create a worse
 * one: it would spend one of the visitor's two anonymous predictions before
 * they asked for anything. So this renders a pick the model has ALREADY
 * published for today, which costs no allowance and is the same data /picks
 * serves. The form below is then an invitation rather than a toll gate.
 *
 * Nothing here is generated for display. If the slate is empty, this renders
 * nothing and the predictor stands alone — an invented example would be worse
 * than no example.
 */
export function TodaysPrediction({ seed }: { seed?: Pick | null }) {
  // Seeded from the server, so the card is in the first paint and reserves
  // its own space. The client fetch below is only a fallback for the case
  // where the server call timed out — it is not the normal path.
  const [pick, setPick] = useState<Pick | null>(seed ?? null);
  const [state, setState] = useState<"loading" | "ready" | "empty">(
    seed ? "ready" : "loading",
  );

  useEffect(() => {
    if (seed) {
      track("prediction_view", { source: "home_featured", league: seed.league });
      return;
    }
    let cancelled = false;
    api
      .picks({ mode: "upcoming", n: 5 })
      .then((r) => {
        if (cancelled) return;
        const first = r.picks?.[0];
        if (first) {
          setPick(first);
          setState("ready");
          track("prediction_view", { source: "home_featured", league: first.league });
        } else {
          setState("empty");
        }
      })
      .catch(() => !cancelled && setState("empty"));
    return () => {
      cancelled = true;
    };
  }, [seed]);

  if (state === "empty") return null;

  return (
    <section aria-labelledby="todays-prediction" className="mb-8">
      <div className="flex items-baseline justify-between gap-3 mb-3">
        <h2 id="todays-prediction" className="font-display text-ds-lg font-bold text-ds-fg">
          Today&apos;s prediction
        </h2>
        <Link
          href="/picks"
          onClick={() => track("prediction_view", { source: "home_see_all" })}
          className="inline-flex items-center gap-1 text-ds-sm font-medium text-ds-accent hover:underline underline-offset-4"
        >
          See all
          <ArrowRight size={14} strokeWidth={2} aria-hidden="true" />
        </Link>
      </div>

      {state === "loading" || !pick ? (
        // Same shape as the card, so nothing jumps when the real one arrives.
        <div
          aria-hidden="true"
          className="h-[188px] rounded-3xl border border-outline-subtle bg-surface-raised/70 animate-pulse"
        />
      ) : (
        <PremiumMatchCard pick={personalizePicks([pick], loadPreferences(), 1)[0]} rank={1} />
      )}

      <p className="mt-3 text-ds-xs text-ds-muted">
        Published before kickoff and graded from the same stored slate — win or lose.{" "}
        <Link href="/track-record" className="underline underline-offset-2 hover:text-ds-fg">
          See the record
        </Link>
        .
      </p>
    </section>
  );
}
