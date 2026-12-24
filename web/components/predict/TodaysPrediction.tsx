"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { track } from "@vercel/analytics";
import { api, type Pick } from "@/lib/api";
import { TodaysPickCard } from "./TodaysPickCard";
import { matchDay, pickKickoff } from "@/lib/kickoffTime";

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
      {/* No "See all" beside this any more. The hero's "See today's picks"
          button sits a column away and goes to the same place; two routes to
          /picks on one screen is a choice the reader should not have to make. */}
      <div className="flex items-baseline justify-between gap-3 mb-3">
        <h2 id="todays-prediction" className="font-display text-ds-lg font-bold text-ds-fg" suppressHydrationWarning>
          {pick && matchDay(pickKickoff(pick)) !== "today" ? "One of our next published picks" : "One of today's published picks"}
        </h2>
      </div>

      {/* The compact card, not the full PremiumMatchCard. That one belongs on
          /picks where a reader is working through a list; on the first screen
          it filled the viewport with reasoning bullets when the job was to
          show one glanceable sample. TodaysPickCard carries its own loading
          skeleton, so nothing jumps. */}
      <TodaysPickCard pick={pick ?? undefined} />

      <p className="mt-3 text-ds-xs text-ds-muted">
        We saved this pick before kickoff. Once it settles, the result stays on our record, win or lose.{" "}
        <Link href="/track-record" className="underline underline-offset-2 hover:text-ds-fg">
          View the record
        </Link>
        .
      </p>
    </section>
  );
}
