"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { CoachChat } from "@/components/CoachChat";
import Link from "next/link";

export default function CoachPage() {
  return (
    <Suspense fallback={<div className="max-w-3xl mx-auto px-4 py-16 text-center text-ink-tertiary">Loading…</div>}>
      <CoachInner />
    </Suspense>
  );
}

/** URL-driven pre-population — lets other pages deep-link into the Coach
 *  with a match context and even a starter question pre-loaded. Used by
 *  the Slip Audit modal's "Ask Coach why?" button on flagged legs.
 *
 *  Query params:
 *    - league, home, away → matchContext
 *    - q → auto-sent as the first user message
 */
function CoachInner() {
  const search = useSearchParams();
  const league = search.get("league") || undefined;
  const home = search.get("home") || undefined;
  const away = search.get("away") || undefined;
  const q = search.get("q") || undefined;

  const matchContext = league || home || away ? { league, home, away } : undefined;

  return (
    <div className="max-w-3xl mx-auto px-4 py-8 space-y-6">
      <div>
        <div className="text-caption text-ng-green-light font-bold tracking-widest uppercase mb-1">🤖 AI PUNDIT</div>
        <h1 className="font-display text-h1 font-bold">Ask the Coach</h1>
        <p className="text-ink-secondary mt-2 max-w-2xl">
          Chat with an AI football pundit that reads real form and head-to-head data before answering.
          Ask about any team, matchup, or pick from a supported league.
        </p>
      </div>

      <CoachChat matchContext={matchContext} initialMessage={q} heightClass="h-[60vh]" />

      <div className="card p-4 border-outline-subtle bg-surface-base/50 text-caption text-ink-tertiary space-y-2">
        <div className="font-semibold text-ink-secondary">Supported leagues</div>
        <div>
          EPL · Championship · Bundesliga · Serie A · La Liga · Ligue 1 · Eredivisie ·
          Primeira · Belgian Pro · Scottish Premiership · Turkish Süper Lig · MLS
        </div>
        <div className="pt-1">
          Not financial advice · 18+ · <Link href="/settings" className="text-ng-green-light hover:underline">Change preferences</Link>
        </div>
      </div>
    </div>
  );
}
