"use client";

import { Bot } from "lucide-react";
import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { CoachChat } from "@/components/CoachChat";
import Link from "next/link";

export default function CoachPage() {
  return (
    <Suspense
      fallback={
        <div className="max-w-3xl mx-auto px-4 py-16 space-y-4">
          <div className="h-8 w-48 bg-surface-hover/60 rounded-lg animate-pulse" />
          <div className="h-96 bg-surface-hover/60 rounded-3xl animate-pulse" />
        </div>
      }
    >
      <CoachInner />
    </Suspense>
  );
}

function CoachInner() {
  const search = useSearchParams();
  const league = search.get("league") || undefined;
  const home = search.get("home") || undefined;
  const away = search.get("away") || undefined;
  const q = search.get("q") || undefined;

  const matchContext = league || home || away ? { league, home, away } : undefined;

  return (
    <div className="max-w-3xl mx-auto px-4 py-8 sm:py-10 space-y-6">
      {/* Hero — glass surface, matches account/settings language */}
      <header className="relative overflow-hidden rounded-3xl border border-info/25 bg-gradient-to-br from-info/12 via-surface-raised to-surface-hover p-5 shadow-xl">
        <div className="absolute -top-16 -right-14 w-52 h-52 rounded-full bg-info opacity-15 blur-3xl pointer-events-none" aria-hidden="true" />
        <div className="absolute -bottom-20 -left-10 w-52 h-52 rounded-full bg-ng-green opacity-10 blur-3xl pointer-events-none" aria-hidden="true" />
        <div className="relative flex items-start gap-4">
          <div className="shrink-0 w-14 h-14 rounded-2xl bg-gradient-to-br from-info via-info to-cyan-500 grid place-items-center text-white text-2xl shadow-lg"><Bot size={16} strokeWidth={2} aria-hidden="true" /></div>
          <div className="flex-1 min-w-0">
            <div className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border border-ds-info/40 bg-ds-info/15 text-ds-info text-[10px] font-bold uppercase tracking-widest mb-1.5">
              AI Pundit · Silver+
            </div>
            <h1 className="font-display text-h1 font-extrabold text-ink-primary leading-tight">
              Ask the Coach
            </h1>
            <p className="text-body-sm text-ink-secondary mt-1.5 leading-relaxed max-w-lg">
              Chat with a football pundit that reads real form and head-to-head data before
              answering. Grounded in facts — never guesses.
            </p>
          </div>
        </div>
        {/* Highlight strip */}
        <div className="relative mt-4 pt-4 border-t border-outline-subtle/60 grid grid-cols-3 gap-3">
          <MiniStat label="Grounded" value="H2H + form" />
          <MiniStat label="Language" value="🇳🇬 Pidgin + EN" />
          <MiniStat label="Response" value="< 8s median" />
        </div>
      </header>

      {/* Chat */}
      <CoachChat matchContext={matchContext} initialMessage={q} heightClass="h-[60vh]" />

      {/* Meta / disclaimer */}
      <div className="rounded-2xl border border-outline-subtle bg-surface-raised/60 backdrop-blur-sm p-4 space-y-2">
        <div className="text-caption text-ink-tertiary uppercase tracking-widest font-semibold">
          Supported leagues
        </div>
        <p className="text-body-sm text-ink-secondary leading-relaxed">
          EPL · Championship · League One · League Two · National League · Bundesliga · 2. Bundesliga ·
          Serie A · Serie B · La Liga · Segunda · Ligue 1 · Ligue 2 · Eredivisie · Primeira ·
          Belgian Pro · Scottish Premiership + Championship · Turkish Süper Lig · MLS · Brasileirão ·
          Liga MX · Argentine Primera · J1 · Allsvenskan · Eliteserien · Polish Ekstraklasa ·
          Swiss Super · Austrian Bundesliga · Danish Superliga · Romanian SuperLiga · UCL / UEL / UECL qualifiers.
        </p>
        <div className="pt-2 border-t border-outline-subtle/60 flex items-center gap-3 text-caption text-ink-tertiary flex-wrap">
          <span>Not financial advice · 18+</span>
          <span className="opacity-40" aria-hidden="true">·</span>
          <Link href="/settings" className="text-ds-accent hover:underline">Change preferences</Link>
        </div>
      </div>
    </div>
  );
}

function MiniStat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-[10px] text-ink-tertiary uppercase tracking-widest font-semibold">{label}</div>
      <div className="text-body-sm text-ink-primary font-semibold mt-0.5 truncate">{value}</div>
    </div>
  );
}
