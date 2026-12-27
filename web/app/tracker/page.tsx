"use client";

import { Bot, Calculator, Check, ClipboardList, Download, Upload, X } from "lucide-react";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { api, type Pick } from "@/lib/api";
import { useSession } from "@/lib/useSession";
import {
  loadBets, saveBet, updateBetStatus, deleteBet,
  loadBankroll, saveBankroll,
  clearLocalTracker, loadLocalTrackerSnapshot,
  replaceLocalBets, betsFromCsv, betsToCsv, computeTrackerInsights,
  computeStats, shadowKellyPnL,
  type Bet, type BetStatus,
} from "@/lib/tracker";
import { kellyRecommendation } from "@/lib/kelly";
import { decisionFromSearch, pickFromDecision } from "@/lib/decision";
import { readSlip, slipAsTrackerEntry } from "@/lib/predictorSlip";
import { Button } from "@/components/ui/Button";
import { Pagination } from "@/components/ui/Pagination";
import { DecisionPanel } from "@/components/DecisionPanel";
import { displayPickTerms } from "@/lib/pickLabel";
import { CinematicPageShell } from "@/components/CinematicPageShell";

function trackerId(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return `bet-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  }
}

export default function TrackerPage() {
  const pageSize = 20;
  const csvInput = useRef<HTMLInputElement>(null);
  const [bets, setBets] = useState<Bet[]>([]);
  const [bankroll, setBankroll] = useState(10_000);
  const [showAdd, setShowAdd] = useState(false);
  const [prefillPick, setPrefillPick] = useState<Pick | null>(null);
  const [prefillSlip, setPrefillSlip] = useState<SlipPrefill | null>(null);
  const [picks, setPicks] = useState<Pick[]>([]);
  const [filter, setFilter] = useState<"all" | "pending" | "settled">("all");
  const [page, setPage] = useState(1);
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const [syncState, setSyncState] = useState<"loading" | "account" | "browser" | "error">("loading");
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const { user, loading: sessionLoading } = useSession();

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    // A slip from the match predictor arrives as ?slip=1 and is read from
    // this browser, so the legs never travel in the URL.
    if (params.get("slip") === "1") {
      const legs = readSlip();
      if (legs.length > 0) {
        setPrefillSlip({ ...slipAsTrackerEntry(legs), legs: legs.length });
        setShowAdd(true);
      }
      return;
    }
    const decision = decisionFromSearch(params);
    const pick = decision ? pickFromDecision(decision) : null;
    if (!pick) return;
    setPrefillPick(pick);
    setShowAdd(true);
  }, []);

  const refreshAccount = useCallback(async () => {
    const snapshot = await api.tracker();
    setBets(snapshot.bets);
    setBankroll(snapshot.bankroll);
    setSyncState("account");
    if (snapshot.auto_settled > 0) {
      setSyncMessage(`${snapshot.auto_settled} linked ${snapshot.auto_settled === 1 ? "bet was" : "bets were"} settled from official results.`);
    }
    return snapshot;
  }, []);

  useEffect(() => {
    // Pass email so paid tiers get their full 10-25 pick allowance — but only
    // once the session has resolved. Firing while it restores sends no email
    // and silently caps a paid user at the 3-pick free slate.
    if (sessionLoading) return;
    let cancelled = false;
    if (!user?.email) {
      setBets(loadBets());
      setBankroll(loadBankroll());
      setSyncState("browser");
    } else {
      setSyncState("loading");
      setSyncMessage(null);
      const local = loadLocalTrackerSnapshot();
      refreshAccount()
        .then(async (snapshot) => {
          if (cancelled || local.bets.length === 0) return;
          const result = await api.importTrackedBets(local.bets);
          if (snapshot.bets.length === 0 && local.bankroll != null) {
            await api.saveTrackerBankroll(local.bankroll);
          }
          if (result.rejected > 0) {
            throw new Error(`${result.rejected} browser ${result.rejected === 1 ? "record" : "records"} could not be imported. Browser data was kept.`);
          }
          clearLocalTracker();
          if (!cancelled) {
            setSyncMessage(`${result.imported} browser ${result.imported === 1 ? "record" : "records"} moved safely to your account.`);
            await refreshAccount();
          }
        })
        .catch((error: unknown) => {
          if (cancelled) return;
          setSyncState("error");
          setSyncMessage(error instanceof Error ? error.message : "Tracker sync failed. Your browser records were kept.");
        });
    }
    api.picks({ mode: "upcoming", n: 30, email: user?.email })
      .then((r) => setPicks(r.picks))
      .catch(() => {});
    return () => { cancelled = true; };
  }, [user?.email, sessionLoading, refreshAccount]);

  const stats = useMemo(() => computeStats(bets), [bets]);
  const shadow = useMemo(() => shadowKellyPnL(bets, bankroll, 0.25), [bets, bankroll]);
  const insights = useMemo(() => computeTrackerInsights(bets, bankroll), [bets, bankroll]);

  function refreshBrowser() { setBets(loadBets()); }
  async function handleLog(payload: Omit<Bet, "id">) {
    setSyncMessage(null);
    if (user?.email) {
      const bet: Bet = { ...payload, id: trackerId() };
      try {
        const saved = await api.saveTrackedBet(bet);
        setBets((current) => [saved, ...current.filter((row) => row.id !== saved.id)]);
        setShowAdd(false);
      } catch (error) {
        setSyncMessage(error instanceof Error ? error.message : "Could not save this bet.");
      }
      return;
    }
    saveBet(payload);
    refreshBrowser();
    setShowAdd(false);
  }
  async function handleSettle(id: string, status: BetStatus) {
    if (user?.email) {
      try {
        const updated = await api.updateTrackedBet(id, status);
        setBets((current) => current.map((row) => row.id === id ? updated : row));
      } catch (error) {
        setSyncMessage(error instanceof Error ? error.message : "Could not update this bet.");
      }
      return;
    }
    updateBetStatus(id, status);
    refreshBrowser();
  }
  async function handleDelete(id: string) {
    // Two-step: first tap arms the confirm, second tap actually deletes.
    // Auto-dismisses after 4s if the user doesn't confirm.
    if (pendingDeleteId === id) {
      if (user?.email) {
        try {
          await api.deleteTrackedBet(id);
          setBets((current) => current.filter((row) => row.id !== id));
        } catch (error) {
          setSyncMessage(error instanceof Error ? error.message : "Could not delete this bet.");
          return;
        }
      } else {
        deleteBet(id);
        refreshBrowser();
      }
      setPendingDeleteId(null);
    } else {
      setPendingDeleteId(id);
      setTimeout(() => setPendingDeleteId((cur) => (cur === id ? null : cur)), 4000);
    }
  }
  function handleBankroll(amount: number) {
    if (!Number.isFinite(amount)) return;
    const safe = Math.min(1_000_000_000_000, Math.max(0, amount));
    setBankroll(safe);
    if (!user?.email) saveBankroll(safe);
  }

  async function persistBankroll() {
    if (!user?.email) return;
    try {
      await api.saveTrackerBankroll(bankroll);
    } catch (error) {
      setSyncMessage(error instanceof Error ? error.message : "Could not save the bankroll.");
    }
  }

  function exportCsv() {
    const blob = new Blob([betsToCsv(bets)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `bankerai-tracker-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  async function importCsv(file: File | undefined) {
    if (!file) return;
    if (file.size > 2_000_000) {
      setSyncMessage("CSV import is limited to 2 MB.");
      return;
    }
    try {
      const parsed = betsFromCsv(await file.text());
      if (parsed.bets.length === 0) {
        setSyncMessage(parsed.rejected ? "No valid tracker records were found." : "The CSV contains no tracker records.");
        return;
      }
      if (user?.email) {
        const result = await api.importTrackedBets(parsed.bets);
        await refreshAccount();
        setSyncMessage(`${result.imported} ${result.imported === 1 ? "record" : "records"} imported · ${result.existing} already present · ${result.rejected + parsed.rejected} rejected.`);
      } else {
        const merged = new Map(loadBets().map((bet) => [bet.id, bet]));
        parsed.bets.forEach((bet) => merged.set(bet.id, bet));
        replaceLocalBets([...merged.values()]);
        refreshBrowser();
        setSyncMessage(`${parsed.bets.length} browser ${parsed.bets.length === 1 ? "record" : "records"} imported · ${parsed.rejected} rejected.`);
      }
    } catch (error) {
      setSyncMessage(error instanceof Error ? error.message : "Could not import this CSV.");
    }
  }

  function openBetForm(pick?: Pick) {
    setPrefillPick(pick || null);
    setShowAdd(true);
  }

  const displayed = bets
    .filter((b) => filter === "all" ? true
      : filter === "pending" ? b.status === "pending"
      : b.status !== "pending")
    .sort((a, b) => b.date_placed.localeCompare(a.date_placed));
  const totalPages = Math.max(1, Math.ceil(displayed.length / pageSize));
  const visibleBets = displayed.slice((page - 1) * pageSize, page * pageSize);

  useEffect(() => { setPage(1); }, [filter]);
  useEffect(() => {
    if (page > totalPages) setPage(totalPages);
  }, [page, totalPages]);

  const you_vs_model_delta = stats.profit - shadow.profit;

  return (
    <CinematicPageShell variant="tracker" maxWidthClassName="max-w-6xl" contentClassName="space-y-10">
      <div>
        <h1 className="text-3xl font-bold"><span className="inline-flex items-center gap-2.5"><ClipboardList size={26} strokeWidth={2} aria-hidden="true" className="text-ink-tertiary" />Personal bet tracker</span></h1>
        <p className="text-ds-muted mt-2 max-w-3xl">
          Log bets using the bookmaker price you actually received. We compute your personal P&amp;L,
          ROI, and win rate. For BankerAI-linked bets, the comparison uses that recorded price with
          the model probability. Signed-in records follow you across devices.
        </p>
      </div>

      <section
        className={`rounded-xl border p-4 text-sm ${
          syncState === "error"
            ? "border-danger/40 bg-danger/10 text-danger"
            : "border-outline-subtle bg-surface-raised text-ink-secondary"
        }`}
        aria-live="polite"
      >
        {syncState === "loading" && "Loading your account tracker…"}
        {syncState === "account" && "Synced securely to your BankerAI account. Linked selections settle from official results."}
        {syncState === "browser" && (
          <>
            This signed-out tracker is stored in this browser only. {" "}
            <Link href="/login?next=/tracker" className="text-ds-accent font-semibold hover:underline">
              Sign in to protect and sync it
            </Link>.
          </>
        )}
        {syncState === "error" && "Account sync is unavailable. Browser records have not been deleted or overwritten."}
        {syncMessage && <div className="mt-1">{syncMessage}</div>}
      </section>

      {/* Bankroll */}
      <section className="card p-6 flex flex-wrap items-center gap-4">
        <div className="flex-1 min-w-0">
          <label htmlFor="bankroll" className="block text-ds-subtle text-xs uppercase tracking-widest">Your bankroll</label>
          <input
            id="bankroll"
            type="number"
            value={bankroll}
            onChange={(e) => handleBankroll(parseFloat(e.target.value) || 0)}
            onBlur={persistBankroll}
            className="bg-transparent border-b border-bg-border text-3xl font-bold w-full mt-1"
            min={0} step={500}
            max={1_000_000_000_000}
          />
          <div className="text-ds-subtle text-xs mt-1">
            Used only to size Kelly examples where a real bookmaker price is available.
          </div>
        </div>
        <button
          type="button"
          onClick={() => showAdd ? setShowAdd(false) : openBetForm()}
          aria-expanded={showAdd}
          className="min-h-11 bg-ds-accent text-ds-accent-fg hover:brightness-[1.08] px-4 rounded-md font-semibold"
        >
          {showAdd ? "Close" : "Log a bet"}
        </button>
      </section>

      {showAdd && (
        <AddBetForm
          key={prefillPick ? `${prefillPick.league}-${prefillPick.home}-${prefillPick.away}-${prefillPick.pick_label}` : prefillSlip ? "slip" : "custom"}
          onSave={handleLog}
          picks={picks}
          initialPick={prefillPick}
          initialSlip={prefillSlip}
          bankroll={bankroll}
        />
      )}

      {/* Big metrics */}
      <section className="grid grid-cols-2 gap-3 md:grid-cols-3 md:gap-4" aria-label="Personal betting statistics">
        <Metric label="Total bets"    value={String(stats.total_bets)}
                sub={`${stats.pending} pending · ${stats.settled_bets} settled`} />
        <Metric label="Win rate"      value={`${(stats.win_rate * 100).toFixed(1)}%`}
                sub={`${stats.wins}W · ${stats.losses}L`}
                color={stats.win_rate >= 0.5 ? "text-ds-accent" : "text-ds-muted"} />
        <Metric label="Profit"
                value={`${stats.profit > 0 ? "+" : ""}₦${Math.round(stats.profit).toLocaleString()}`}
                sub={`ROI ${(stats.roi * 100).toFixed(1)}%`}
                color={stats.profit > 0 ? "text-ds-accent" : stats.profit < 0 ? "text-red-400" : "text-ds-muted"} />
      </section>

      {/* The reader's own bets follow the summary. Below the analysis, backup
          and Kelly guide they started about 4,650px down a phone. */}
      {/* Bet log */}
      <section>
        <div className="flex justify-between items-baseline mb-2">
          <h2 className="text-xl font-semibold">Your bets ({bets.length})</h2>
          <div role="group" aria-label="Filter bets" className="flex bg-bg-card border border-bg-border rounded overflow-hidden text-sm">
            {(["all", "pending", "settled"] as const).map((f) => (
              <button key={f} type="button" onClick={() => setFilter(f)} aria-pressed={filter === f}
                className={`min-h-11 min-w-11 px-3 ${filter === f ? "bg-ds-accent text-ds-accent-fg" : "text-ds-muted"}`}>
                {f}
              </button>
            ))}
          </div>
        </div>

        {bets.length === 0 && (
          <div className="card p-6 text-center text-ds-subtle">
            No bets logged yet. Choose “Log a bet” or select an upcoming BankerAI pick to start tracking.
          </div>
        )}

        <div className="space-y-2">
          {bets.length > 0 && displayed.length === 0 && (
            <div className="card p-6 text-center text-ds-subtle">
              No {filter} bets. Choose another filter to see your log.
            </div>
          )}
          {visibleBets.map((b) => (
            <div key={b.id} className={`card p-3 flex flex-wrap gap-3 items-center border-l-4 ${
              b.status === "win" ? "border-l-ng-green-light"
              : b.status === "loss" ? "border-l-red-500"
              : "border-l-gold/50"
            }`}>
              {/* Status shares the date line and names wrap: beside the badge
                  and delete button they were cut to "Everton …". */}
              <div className="basis-full flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-ds-subtle text-xs">
                    {new Date(b.date_placed).toLocaleDateString("en-NG")}
                    {b.source === "bankerai" && <span className="ml-2 text-ds-accent"><Bot size={16} strokeWidth={2} aria-hidden="true" /> BankerAI</span>}
                  </div>
                  <div className="font-semibold leading-snug [overflow-wrap:anywhere]">{b.selection}</div>
                  {b.home && (
                    <div className="text-ds-subtle text-xs [overflow-wrap:anywhere]">{b.home} vs {b.away}</div>
                  )}
                </div>
                {b.status !== "pending" ? (
                  <span className={`shrink-0 px-2 py-1 rounded text-xs font-bold ${
                    b.status === "win" ? "bg-ng-green/20 text-ds-accent"
                    : b.status === "loss" ? "bg-red-500/20 text-red-400"
                    : "bg-neutral-500/20 text-ds-muted"
                  }`}>
                    {b.status === "win" ? "Won" : b.status === "loss" ? "Lost" : "Push"}
                  </span>
                ) : b.source !== "custom" && (
                  <span className="shrink-0 px-2 py-1 rounded text-xs font-semibold bg-info/15 text-ds-info">
                    Awaiting result
                  </span>
                )}
              </div>
              <div className="basis-full flex flex-wrap items-center gap-1">
                <div className={`text-sm tabular-nums ${b.status === "pending" && b.source === "custom" ? "basis-full" : ""}`}>
                  ₦{b.stake.toLocaleString()} @ {b.odds}
                  <span className="text-ds-subtle text-xs"> · potential ₦{Math.round(b.stake * b.odds).toLocaleString()}</span>
                </div>
                {b.status === "pending" && b.source === "custom" && (
                  <div className="flex gap-1">
                    <button type="button" onClick={() => handleSettle(b.id, "win")}
                      className="min-h-11 bg-ng-green/20 hover:bg-ng-green/40 text-ds-accent px-3 rounded text-xs font-bold">
                      <Check size={16} strokeWidth={2} aria-hidden="true" /> Won
                    </button>
                    <button type="button" onClick={() => handleSettle(b.id, "loss")}
                      className="min-h-11 bg-red-500/20 hover:bg-red-500/40 text-red-400 px-3 rounded text-xs font-bold">
                      <X size={16} strokeWidth={2} aria-hidden="true" /> Lost
                    </button>
                    <button type="button" onClick={() => handleSettle(b.id, "push")}
                      className="min-h-11 text-ds-subtle hover:text-ink-primary px-3 rounded text-xs">
                      Push
                    </button>
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => handleDelete(b.id)}
                  aria-label={pendingDeleteId === b.id ? `Confirm delete ${b.selection}` : `Delete ${b.selection}`}
                  className={
                    pendingDeleteId === b.id
                      ? "ml-auto min-h-11 bg-danger/20 border border-danger/40 text-danger font-bold px-3 text-xs rounded"
                      : "ml-auto min-h-11 text-ink-tertiary hover:text-danger px-3 text-xs"
                  }
                  title={pendingDeleteId === b.id ? "Tap again to confirm delete" : "Delete this bet"}
                >
                  {pendingDeleteId === b.id ? "Confirm delete" : "Delete"}
                </button>
              </div>
              {b.source === "bankerai" && b.league && b.home && b.away && b.pick_label && b.pick_prob != null && b.fair_odds != null && (
                <details className="basis-full rounded-ds-md border border-ds-border bg-ds-inset">
                  <summary className="min-h-11 cursor-pointer px-3 py-3 text-ds-xs font-semibold text-ds-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ds-accent">
                    Review this tracked decision
                  </summary>
                  <div className="border-t border-ds-border p-3">
                    <DecisionPanel context={{
                      league: b.league,
                      date: b.match_date,
                      home: b.home,
                      away: b.away,
                      market: b.market,
                      selection: b.selection,
                      pickLabel: b.pick_label,
                      probability: b.pick_prob,
                      fairOdds: b.fair_odds,
                      bookmakerOdds: b.odds,
                      source: "tracker",
                    }} />
                  </div>
                </details>
              )}
            </div>
          ))}
        </div>
        <Pagination
          page={page}
          totalPages={totalPages}
          onChange={setPage}
          totalItems={displayed.length}
          pageSize={pageSize}
          itemNoun="bets"
          className="mt-5"
        />
      </section>

      <TrackerInsightsPanel insights={insights} bankroll={bankroll} />

      {/* You vs Model */}
      <section className="card p-6" aria-labelledby="model-comparison-title">
        <h2 id="model-comparison-title" className="text-ds-subtle text-xs uppercase tracking-widest mb-2">Your stakes vs quarter-Kelly</h2>
        <div className="grid md:grid-cols-3 gap-6 items-center">
          <div>
            <div className="text-lg text-ds-muted">Your P&amp;L</div>
            <div className={`text-3xl font-extrabold ${stats.profit > 0 ? "text-ds-accent" : stats.profit < 0 ? "text-red-400" : "text-ds-muted"}`}>
              {stats.profit > 0 ? "+" : ""}₦{Math.round(stats.profit).toLocaleString()}
            </div>
          </div>
          <div className="text-center">
            <div className={`text-3xl font-bold ${shadow.n === 0 ? "text-ds-muted" : you_vs_model_delta >= 0 ? "text-ds-accent" : "text-red-400"}`}>
              {shadow.n === 0 ? "—" : `${you_vs_model_delta >= 0 ? "+" : ""}₦${Math.round(you_vs_model_delta).toLocaleString()}`}
            </div>
            <div className="text-xs text-ds-subtle uppercase tracking-widest mt-1">
              {shadow.n === 0 ? "No settled linked bets yet" : "Difference on linked bets"}
            </div>
          </div>
          <div className="text-right">
            <div className="text-lg text-ds-muted">Model (¼ Kelly)</div>
            <div className={`text-3xl font-extrabold ${shadow.profit > 0 ? "text-ds-accent" : shadow.profit < 0 ? "text-red-400" : "text-ds-muted"}`}>
              {shadow.profit > 0 ? "+" : ""}₦{Math.round(shadow.profit).toLocaleString()}
            </div>
          </div>
        </div>
        <div className="text-ds-subtle text-xs mt-4 text-center">
          Hypothetical replay of settled BankerAI-linked bets using the model probability and the
          bookmaker odds you recorded. It is not part of BankerAI&apos;s published Track Record.
        </div>
      </section>

      {/* Kelly recommendations */}
      <section>
        <h2 className="text-xl font-semibold mb-2"><Calculator size={16} strokeWidth={2} aria-hidden="true" /> Kelly guide for upcoming picks</h2>
        <p className="text-ds-subtle text-sm mb-4">
          Kelly needs two different inputs: the model probability and a bookmaker&apos;s decimal odds.
          BankerAI&apos;s fair odds are a model price, not an available bookmaker price, so no stake is
          shown unless a bookmaker price is present.
        </p>
        <div className="grid md:grid-cols-2 gap-3">
          {picks.slice(0, 8).map((p, i) => {
            const bookmakerOdds = p.book_odds && p.book_odds > 1 ? p.book_odds : null;
            const rec = bookmakerOdds
              ? kellyRecommendation(p.pick_prob, bookmakerOdds, bankroll, "quarter")
              : null;
            return (
              <div key={i} className="card p-4">
                <div className="flex justify-between items-baseline gap-3 mb-2">
                  <div className="min-w-0">
                    <div className="text-ds-subtle text-xs">{p.flag} {p.league_name}</div>
                    <div className="font-semibold truncate">
                      {displayPickTerms(p).selection}
                    </div>
                    <div className="text-ds-subtle text-xs truncate">{p.home} vs {p.away}</div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-ds-subtle text-xs">Model</div>
                    <div className="font-bold">{Math.round(p.pick_prob * 100)}%</div>
                    <div className="text-ds-accent text-xs">Fair odds {p.fair_odds.toFixed(2)}</div>
                  </div>
                </div>
                <div className="flex justify-between gap-3 mt-3 pt-3 border-t border-bg-border text-sm">
                  <div>
                    <div className="text-ds-subtle text-xs">Bookmaker odds</div>
                    <div className="font-bold">{bookmakerOdds ? bookmakerOdds.toFixed(2) : "Not supplied"}</div>
                  </div>
                  <div className="text-center">
                    <div className="text-ds-subtle text-xs">¼ Kelly</div>
                    <div className="text-ds-muted text-xs">
                      {rec ? `₦${rec.suggested_stake.toLocaleString()}` : "Enter your price"}
                      {rec?.cap_applied && <span className="text-ds-warn ml-1">(capped)</span>}
                    </div>
                  </div>
                  <div className="text-right">
                    <button
                      type="button"
                      onClick={() => openBetForm(p)}
                      className="min-h-11 bg-ng-green/20 hover:bg-ng-green/40 border border-ng-green/40 text-ds-accent px-3 rounded text-xs font-semibold"
                    >
                      Use this pick
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <section className="card p-6" aria-labelledby="tracker-backup-title">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 id="tracker-backup-title" className="text-xl font-semibold">Backup and move your record</h2>
            <p className="mt-1 text-ds-subtle text-sm">
              Export a portable CSV or restore a BankerAI tracker export. Imports are idempotent by record ID.
            </p>
          </div>
          <Button type="button" variant="secondary" icon={Download} onClick={exportCsv} disabled={bets.length === 0}>
            Export CSV
          </Button>
        </div>
        <div className="mt-4 max-w-lg">
          <p className="mb-1 text-ds-xs font-medium text-ds-muted">Import BankerAI tracker CSV</p>
          <input
            ref={csvInput}
            type="file"
            accept=".csv,text/csv"
            hidden
            onChange={(event) => { void importCsv(event.target.files?.[0]); event.target.value = ""; }}
          />
          <Button type="button" variant="secondary" icon={Upload} aria-describedby="tracker-csv-help" onClick={() => csvInput.current?.click()}>
            Choose CSV file
          </Button>
          <p id="tracker-csv-help" className="mt-1 flex items-center gap-1 text-ds-xs text-ds-subtle">
            Maximum 2 MB. Existing record IDs are not duplicated.
          </p>
        </div>
      </section>

      <div className="text-center text-ds-subtle text-xs pt-8">
        {syncState === "account" ? "Account-synced personal record." : "Signed-out records stay in this browser."}{" "}
        Not financial advice · 18+ · Play responsibly.
      </div>
    </CinematicPageShell>
  );
}

function TrackerInsightsPanel({ insights, bankroll }: {
  insights: ReturnType<typeof computeTrackerInsights>;
  bankroll: number;
}) {
  const values = [bankroll, ...insights.curve.map((point) => point.value)];
  const minimum = Math.min(...values);
  const maximum = Math.max(...values);
  const span = Math.max(1, maximum - minimum);
  const points = values.map((value, index) => {
    const x = values.length === 1 ? 0 : (index / (values.length - 1)) * 600;
    const y = 110 - ((value - minimum) / span) * 100;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(" ");
  const exposureTone = insights.current_open_fraction >= 0.1
    ? "text-danger"
    : insights.current_open_fraction >= 0.05 ? "text-ds-warn" : "text-ds-accent";

  return (
    <section className="card p-6 space-y-5" aria-labelledby="tracker-insights-title">
      <div>
        <h2 id="tracker-insights-title" className="text-xl font-semibold">Bankroll and exposure</h2>
        <p className="mt-1 text-ds-subtle text-sm">Calculated only from the bookmaker prices and stakes in your personal tracker.</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-ds-md border border-ds-border bg-ds-inset p-4">
          <div className="text-ds-xs uppercase tracking-widest text-ds-subtle">Open stakes</div>
          <div className={`mt-1 text-2xl font-bold tabular-nums ${exposureTone}`}>
            ₦{Math.round(insights.current_open_stake).toLocaleString()}
          </div>
          <div className="mt-1 text-ds-xs text-ds-subtle">
            {(insights.current_open_fraction * 100).toFixed(1)}% of the bankroll entered above
          </div>
          {insights.current_open_fraction >= 0.1 && (
            <p role="alert" className="mt-2 text-ds-xs text-danger">
              Open stakes are at least 10% of your bankroll. Review total exposure before adding another wager.
            </p>
          )}
        </div>
        <div className="rounded-ds-md border border-ds-border bg-ds-inset p-4">
          <div className="text-ds-xs uppercase tracking-widest text-ds-subtle">Maximum drawdown</div>
          <div className="mt-1 text-2xl font-bold tabular-nums text-ds-fg">
            ₦{Math.round(insights.max_drawdown).toLocaleString()}
          </div>
          <div className="mt-1 text-ds-xs text-ds-subtle">Largest peak-to-trough decline in settled tracker results</div>
        </div>
      </div>

      {insights.curve.length > 0 ? (
        <div>
          <div className="mb-2 text-ds-xs uppercase tracking-widest text-ds-subtle">Settled bankroll path</div>
          <svg
            viewBox="0 0 600 120"
            className="h-32 w-full overflow-visible rounded-ds-md border border-ds-border bg-ds-inset p-2"
            role="img"
            aria-label={`Bankroll path across ${insights.curve.length} settled bets, from ₦${Math.round(bankroll).toLocaleString()} to ₦${Math.round(insights.curve.at(-1)?.value || bankroll).toLocaleString()}`}
          >
            <polyline points={points} fill="none" stroke="currentColor" strokeWidth="4" className="text-ds-accent" vectorEffect="non-scaling-stroke" />
          </svg>
        </div>
      ) : (
        <p className="text-ds-subtle text-sm">The bankroll path appears after your first settled record.</p>
      )}

      <div className="grid gap-4 md:grid-cols-3">
        <Breakdown title="By league" rows={insights.by_league} />
        <Breakdown title="By market" rows={insights.by_market} />
        <Breakdown title="By bookmaker" rows={insights.by_bookmaker} />
      </div>
    </section>
  );
}

function Breakdown({ title, rows }: {
  title: string;
  rows: ReturnType<typeof computeTrackerInsights>["by_league"];
}) {
  return (
    <div>
      <h3 className="text-ds-sm font-semibold text-ds-fg">{title}</h3>
      {rows.length === 0 ? (
        <p className="mt-2 text-ds-xs text-ds-subtle">No settled records.</p>
      ) : (
        <ul className="mt-2 space-y-2">
          {rows.slice(0, 5).map((row) => (
            <li key={row.label} className="flex items-baseline justify-between gap-2 text-ds-xs">
              <span className="truncate text-ds-muted">{row.label} · {row.bets}</span>
              <span className={`shrink-0 tabular-nums ${row.profit > 0 ? "text-ds-accent" : row.profit < 0 ? "text-danger" : "text-ds-subtle"}`}>
                {row.profit > 0 ? "+" : ""}₦{Math.round(row.profit).toLocaleString()}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Metric({ label, value, sub, color = "text-white" }:
  { label: string; value: string; sub?: string; color?: string }) {
  return (
    <div className="card p-4">
      <div className="text-ds-subtle text-xs uppercase tracking-widest">{label}</div>
      <div className={`text-3xl font-extrabold mt-1 ${color}`}>{value}</div>
      {sub && <div className="text-ds-subtle text-xs mt-1">{sub}</div>}
    </div>
  );
}

interface SlipPrefill { selection: string; notes: string; odds: number | null; legs: number }

function AddBetForm({ onSave, picks, initialPick, initialSlip = null, bankroll }:
  { onSave: (b: Omit<Bet, "id">) => void; picks: Pick[]; initialPick: Pick | null; initialSlip?: SlipPrefill | null; bankroll: number }) {
  const [selection, setSelection] = useState(initialPick ? displayPickTerms(initialPick).selection : initialSlip?.selection ?? "");
  const [odds, setOdds] = useState(initialPick?.book_odds ? String(initialPick.book_odds) : initialSlip?.odds ? String(initialSlip.odds) : "");
  const [stake, setStake] = useState("");
  const [bookmaker, setBookmaker] = useState("");
  const [notes, setNotes] = useState(initialSlip?.notes ?? "");
  // A predictor slip is logged as one custom bet and settled by hand: its
  // legs are the user's own selections, not gradable BankerAI picks.
  const [slipMarket, setSlipMarket] = useState(initialSlip ? `Accumulator (${initialSlip.legs} legs)` : undefined);
  const [linkedPick, setLinkedPick] = useState<Pick | null>(initialPick);
  const [formError, setFormError] = useState<string | null>(null);

  function selectPick(p: Pick) {
    setLinkedPick(p);
    setSlipMarket(undefined);
    setSelection(displayPickTerms(p).selection);
    setOdds(p.book_odds && p.book_odds > 1 ? String(p.book_odds) : "");
    setStake("");
    setFormError(null);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const o = parseFloat(odds);
    const s = parseFloat(stake);
    if (!selection.trim()) { setFormError("Enter the selection you placed."); return; }
    if (!Number.isFinite(o) || o <= 1 || o > 10_000) { setFormError("Enter valid decimal bookmaker odds between 1.01 and 10,000."); return; }
    if (!Number.isFinite(s) || s <= 0 || s > 1_000_000_000_000) { setFormError("Enter a stake greater than ₦0."); return; }
    onSave({
      date_placed: new Date().toISOString(),
      selection: selection.trim(),
      odds: o, stake: s,
      bookmaker: bookmaker.trim() || undefined,
      notes: notes.trim() || undefined,
      source: linkedPick ? "bankerai" : "custom",
      status: "pending",
      pick_prob: linkedPick?.pick_prob,
      fair_odds: linkedPick?.fair_odds,
      match_date: linkedPick?.date || undefined,
      pick_label: linkedPick?.pick_label,
      market: linkedPick?.market ?? slipMarket,
      league: linkedPick?.league,
      home: linkedPick?.home,
      away: linkedPick?.away,
    });
    setSelection(""); setOdds(""); setStake(""); setBookmaker(""); setNotes(""); setLinkedPick(null); setSlipMarket(undefined); setFormError(null);
  }

  const linkedRecommendation = linkedPick && parseFloat(odds) > 1
    ? kellyRecommendation(linkedPick.pick_prob, parseFloat(odds), bankroll, "quarter")
    : null;

  return (
    <form onSubmit={submit} className="card p-6 space-y-4" noValidate>
      {slipMarket && (
        <p className="rounded-ds-md border border-ds-border bg-ds-inset px-3 py-2 text-ds-xs text-ds-muted">
          <b className="text-ds-fg">From your predictor slip.</b> The legs are listed in the notes.
          {initialSlip?.odds == null && " Enter the total odds your bookmaker gave you."}{" "}
          Mark it won or lost yourself once the matches finish.
        </p>
      )}
      <div className="grid md:grid-cols-2 gap-3">
        <div className="md:col-span-2">
          <label htmlFor="bet-selection" className="block text-ds-muted text-xs mb-1">
            Selection *
            {linkedPick && (
              <button type="button" onClick={() => setLinkedPick(null)}
                className="ml-2 min-h-11 px-1 text-ds-warn hover:underline text-xs">
                (unlink from BankerAI pick)
              </button>
            )}
          </label>
          <input
            id="bet-selection"
            value={selection}
            onChange={(e) => setSelection(e.target.value)}
            placeholder="Man City to win, Over 2.5, …"
            maxLength={160}
            required
            className="min-h-11 w-full bg-bg-dark border border-bg-border rounded-md px-3 text-sm"
          />
        </div>
        <div>
          <label htmlFor="bet-odds" className="block text-ds-muted text-xs mb-1">Bookmaker odds (decimal) *</label>
          <input id="bet-odds" type="number" value={odds} onChange={(e) => setOdds(e.target.value)}
            placeholder="1.50" step={0.01} min={1.01} max={10000} required
            className="min-h-11 w-full bg-bg-dark border border-bg-border rounded-md px-3 text-sm" />
          {linkedPick && (
            <div className="mt-1 text-ds-subtle text-xs">
              Model fair odds: {linkedPick.fair_odds.toFixed(2)} (reference only)
            </div>
          )}
        </div>
        <div>
          <label htmlFor="bet-stake" className="block text-ds-muted text-xs mb-1">Stake (₦) *</label>
          <input id="bet-stake" type="number" value={stake} onChange={(e) => setStake(e.target.value)}
            placeholder="1000" step={100} min={1} max={1_000_000_000_000} required
            className="min-h-11 w-full bg-bg-dark border border-bg-border rounded-md px-3 text-sm" />
          {linkedRecommendation && (
            <button type="button" onClick={() => setStake(String(linkedRecommendation.suggested_stake))}
              className="mt-1 min-h-11 text-left text-ds-accent text-xs hover:underline">
              Use quarter-Kelly example: ₦{linkedRecommendation.suggested_stake.toLocaleString()}
            </button>
          )}
        </div>
        <div>
          <label htmlFor="bet-book" className="block text-ds-muted text-xs mb-1">Bookmaker</label>
          <input id="bet-book" value={bookmaker} onChange={(e) => setBookmaker(e.target.value)}
            placeholder="Bookmaker name" maxLength={80}
            className="min-h-11 w-full bg-bg-dark border border-bg-border rounded-md px-3 text-sm" />
        </div>
        <div>
          <label htmlFor="bet-notes" className="block text-ds-muted text-xs mb-1">Notes</label>
          <input id="bet-notes" value={notes} onChange={(e) => setNotes(e.target.value)}
            placeholder="Reason or context" maxLength={500}
            className="min-h-11 w-full bg-bg-dark border border-bg-border rounded-md px-3 text-sm" />
        </div>
      </div>

      {picks.length > 0 && !linkedPick && (
        <div>
          <div className="text-ds-subtle text-xs mb-2">Or pick one from BankerAI:</div>
          <div className="flex flex-wrap gap-2">
            {picks.slice(0, 5).map((p, i) => (
              <button key={i} type="button"
                onClick={() => selectPick(p)}
                className="min-h-11 bg-bg-dark border border-bg-border hover:border-ng-green text-xs px-3 rounded-md">
                {p.flag} {displayPickTerms(p).selection} · fair {p.fair_odds.toFixed(2)}
              </button>
            ))}
          </div>
        </div>
      )}

      {formError && <div role="alert" className="text-danger text-sm">{formError}</div>}

      <button type="submit"
        className="min-h-11 bg-ds-accent text-ds-accent-fg hover:brightness-[1.08] px-6 rounded-md font-semibold">
        Save bet
      </button>
    </form>
  );
}
