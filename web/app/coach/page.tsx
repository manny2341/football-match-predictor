"use client";

import { Bot } from "lucide-react";
import { Suspense, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { CoachChat } from "@/components/CoachChat";
import Link from "next/link";
import { SUPPORTED_LEAGUES } from "@/lib/trackRecord";
import { decisionFromSearch } from "@/lib/decision";
import { api, type CoachConversation, type CoachConversationSummary } from "@/lib/api";
import { useSession } from "@/lib/useSession";
import { safeValidateUIMessages, type UIMessage } from "ai";
import { Button } from "@/components/ui/Button";
import { CinematicPageShell } from "@/components/CinematicPageShell";

export default function CoachPage() {
  return (
    <CinematicPageShell variant="coach" maxWidthClassName="max-w-4xl">
      <Suspense
        fallback={
          <div className="mx-auto max-w-3xl space-y-4 px-2 py-8" role="status" aria-label="Loading AI Coach">
            <div className="h-8 w-48 animate-pulse rounded-lg bg-surface-hover/60" />
            <div className="h-96 animate-pulse rounded-3xl bg-surface-hover/60" />
          </div>
        }
      >
        <CoachInner />
      </Suspense>
    </CinematicPageShell>
  );
}

function CoachInner() {
  const { user } = useSession();
  const search = useSearchParams();
  const league = search.get("league") || undefined;
  const home = search.get("home") || undefined;
  const away = search.get("away") || undefined;
  const q = search.get("q") || undefined;
  const decision = decisionFromSearch(new URLSearchParams(search.toString()));
  const [history, setHistory] = useState<CoachConversationSummary[]>([]);
  const [activeConversation, setActiveConversation] = useState<CoachConversation | null>(null);
  const [activeMessages, setActiveMessages] = useState<UIMessage[] | undefined>();
  const [newConversationKey, setNewConversationKey] = useState(0);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<string | null>(null);

  const refreshHistory = useCallback(() => {
    if (!user?.email) { setHistory([]); return; }
    api.coachConversations()
      .then((rows) => { setHistory(rows); setHistoryError(null); })
      .catch(() => setHistoryError("Saved conversations could not be loaded."));
  }, [user?.email]);

  useEffect(() => { refreshHistory(); }, [refreshHistory]);

  async function openConversation(id: string) {
    try {
      const conversation = await api.coachConversation(id);
      const checked = await safeValidateUIMessages<UIMessage>({ messages: conversation.messages });
      if (!checked.success) throw new Error("Invalid saved conversation");
      setActiveMessages(checked.data);
      setActiveConversation(conversation);
      setHistoryError(null);
    } catch {
      setHistoryError("That conversation could not be loaded.");
    }
  }

  async function deleteConversation(id: string) {
    if (pendingDelete !== id) {
      setPendingDelete(id);
      window.setTimeout(() => setPendingDelete((current) => current === id ? null : current), 4000);
      return;
    }
    try {
      await api.deleteCoachConversation(id);
      if (activeConversation?.id === id) {
        setActiveConversation(null);
        setActiveMessages(undefined);
      }
      setPendingDelete(null);
      refreshHistory();
    } catch {
      setHistoryError("That conversation could not be deleted.");
    }
  }

  const routeMatchContext = decision
    ? {
        league: decision.league,
        home: decision.home,
        away: decision.away,
        kickoff: decision.date,
        market: decision.market,
        pickLabel: decision.selection,
        pickProb: decision.probability,
      }
    : league || home || away ? { league, home, away } : undefined;
  const saved = activeConversation?.context || {};
  const savedMatchContext = activeConversation ? {
    league: typeof saved.league === "string" ? saved.league : undefined,
    home: typeof saved.home === "string" ? saved.home : undefined,
    away: typeof saved.away === "string" ? saved.away : undefined,
    kickoff: typeof saved.kickoff === "string" ? saved.kickoff : undefined,
    market: typeof saved.market === "string" ? saved.market : undefined,
    pickLabel: typeof saved.pickLabel === "string" ? saved.pickLabel : undefined,
    pickProb: typeof saved.pickProb === "number" ? saved.pickProb : undefined,
  } : undefined;
  const matchContext = savedMatchContext || routeMatchContext;

  return (
    <div className="mx-auto max-w-3xl space-y-6">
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
              Ask for a slip at the odds you want, plan a rollover, check a match on your ticket, or
              talk form and head-to-head. Every answer comes from your BankerAI picks and the model,
              with the real chance stated, and says so plainly when the data is missing.
            </p>
          </div>
        </div>
        {/* Highlight strip */}
        <div className="relative mt-4 pt-4 border-t border-outline-subtle/60 grid grid-cols-3 gap-3">
          <MiniStat label="Grounded" value="Your picks + form" />
          <MiniStat label="Language" value="🇳🇬 Pidgin + EN" />
          <MiniStat label="Coverage" value={`${SUPPORTED_LEAGUES} leagues`} />
        </div>
      </header>

      {user?.email && (
        <section className="card p-4" aria-labelledby="coach-history-title">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 id="coach-history-title" className="font-semibold text-ink-primary">Saved conversations</h2>
              <p className="text-caption text-ink-tertiary mt-1">Continue on any signed-in device.</p>
            </div>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => { setActiveConversation(null); setActiveMessages(undefined); setNewConversationKey((value) => value + 1); }}
            >
              New conversation
            </Button>
          </div>
          {historyError && <p role="alert" className="mt-3 text-body-sm text-danger">{historyError}</p>}
          {history.length > 0 ? (
            <ul className="mt-3 divide-y divide-outline-subtle">
              {history.map((row) => (
                <li key={row.id} className="flex items-center gap-2 py-2">
                  <button
                    type="button"
                    onClick={() => { void openConversation(row.id); }}
                    className="min-h-11 flex-1 min-w-0 text-left rounded-ds-sm px-2 hover:bg-ds-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ds-accent"
                  >
                    <span className="block truncate text-body-sm font-semibold text-ink-primary">{row.title}</span>
                    <span className="block text-caption text-ink-tertiary">Updated {new Date(row.updated_at).toLocaleDateString("en-NG")}</span>
                  </button>
                  <Button
                    type="button"
                    size="sm"
                    variant={pendingDelete === row.id ? "danger" : "ghost"}
                    onClick={() => { void deleteConversation(row.id); }}
                    aria-label={pendingDelete === row.id ? `Confirm delete ${row.title}` : `Delete ${row.title}`}
                  >
                    {pendingDelete === row.id ? "Confirm" : "Delete"}
                  </Button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-3 text-body-sm text-ink-tertiary">Your first completed Coach exchange will appear here.</p>
          )}
        </section>
      )}

      {/* Chat */}
      <CoachChat
        key={activeConversation?.id || `new-${newConversationKey}`}
        conversationId={activeConversation?.id}
        initialMessages={activeMessages}
        matchContext={matchContext}
        initialMessage={activeConversation ? undefined : q}
        heightClass="h-[60vh]"
        onConversationSaved={refreshHistory}
      />

      {/* Meta / disclaimer */}
      <div className="rounded-2xl border border-outline-subtle bg-surface-raised/60 backdrop-blur-sm p-4 space-y-2">
        <div className="text-caption text-ink-tertiary uppercase tracking-widest font-semibold">
          Supported leagues
        </div>
        <p className="text-body-sm text-ink-secondary leading-relaxed">
          The Coach uses BankerAI&apos;s {SUPPORTED_LEAGUES} supported domestic leagues and the same
          cross-league UEFA coverage as the Predictor. Answers depend on form and head-to-head rows
          actually available for the clubs you ask about.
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
