"use client";

import { Bot, Calculator, Check, ClipboardList, X } from "lucide-react";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { api, type Pick } from "@/lib/api";
import { useSession } from "@/lib/useSession";
import {
  loadBets, saveBet, updateBetStatus, deleteBet,
  loadBankroll, saveBankroll,
  computeStats, shadowKellyPnL,
  type Bet, type BetStatus,
} from "@/lib/tracker";
import { kellyRecommendation } from "@/lib/kelly";

export default function TrackerPage() {
  const [bets, setBets] = useState<Bet[]>([]);
  const [bankroll, setBankroll] = useState(10_000);
  const [showAdd, setShowAdd] = useState(false);
  const [prefillPick, setPrefillPick] = useState<Pick | null>(null);
  const [picks, setPicks] = useState<Pick[]>([]);
  const [filter, setFilter] = useState<"all" | "pending" | "settled">("all");
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const { user, loading: sessionLoading } = useSession();

  useEffect(() => {
    setBets(loadBets());
    setBankroll(loadBankroll());
    // Pass email so paid tiers get their full 10-25 pick allowance — but only
    // once the session has resolved. Firing while it restores sends no email
    // and silently caps a paid user at the 3-pick free slate.
    if (sessionLoading) return;
    api.picks({ mode: "upcoming", n: 30, email: user?.email })
      .then((r) => setPicks(r.picks))
      .catch(() => {});
  }, [user?.email, sessionLoading]);

  const stats = useMemo(() => computeStats(bets), [bets]);
  const shadow = useMemo(() => shadowKellyPnL(bets, bankroll, 0.25), [bets, bankroll]);

  function refresh() { setBets(loadBets()); }
  function handleLog(payload: Omit<Bet, "id">) { saveBet(payload); refresh(); setShowAdd(false); }
  function handleSettle(id: string, status: BetStatus) { updateBetStatus(id, status); refresh(); }
  function handleDelete(id: string) {
    // Two-step: first tap arms the confirm, second tap actually deletes.
    // Auto-dismisses after 4s if the user doesn't confirm.
    if (pendingDeleteId === id) {
      deleteBet(id);
      setPendingDeleteId(null);
      refresh();
    } else {
      setPendingDeleteId(id);
      setTimeout(() => setPendingDeleteId((cur) => (cur === id ? null : cur)), 4000);
    }
  }
  function handleBankroll(amount: number) {
    if (!Number.isFinite(amount)) return;
    const safe = Math.min(1_000_000_000_000, Math.max(0, amount));
    setBankroll(safe);
    saveBankroll(safe);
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

  const you_vs_model_delta = stats.profit - shadow.profit;

  return (
    <div className="max-w-5xl mx-auto px-4 py-8 space-y-10">
      <div>
        <h1 className="text-3xl font-bold"><span className="inline-flex items-center gap-2.5"><ClipboardList size={26} strokeWidth={2} aria-hidden="true" className="text-ink-tertiary" />Personal bet tracker</span></h1>
        <p className="text-ds-muted mt-2 max-w-3xl">
          Log bets using the bookmaker price you actually received. We compute your personal P&amp;L,
          ROI, and win rate. For BankerAI-linked bets, the comparison uses that recorded price with
          the model probability. Data lives in your browser only.
        </p>
      </div>

      {/* Bankroll */}
      <section className="card p-6 flex flex-wrap items-center gap-4">
        <div className="flex-1 min-w-0">
          <label htmlFor="bankroll" className="block text-ds-subtle text-xs uppercase tracking-widest">Your bankroll</label>
          <input
            id="bankroll"
            type="number"
            value={bankroll}
            onChange={(e) => handleBankroll(parseFloat(e.target.value) || 0)}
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
          key={prefillPick ? `${prefillPick.league}-${prefillPick.home}-${prefillPick.away}-${prefillPick.pick_label}` : "custom"}
          onSave={handleLog}
          picks={picks}
          initialPick={prefillPick}
          bankroll={bankroll}
        />
      )}

      {/* Big metrics */}
      <section className="grid md:grid-cols-4 gap-4" aria-label="Personal betting statistics">
        <Metric label="Total bets"    value={String(stats.total_bets)}
                sub={`${stats.pending} pending · ${stats.settled_bets} settled`} />
        <Metric label="Win rate"      value={`${(stats.win_rate * 100).toFixed(1)}%`}
                sub={`${stats.wins}W · ${stats.losses}L`}
                color={stats.win_rate >= 0.5 ? "text-ds-accent" : "text-ds-muted"} />
        <Metric label="Profit"
                value={`${stats.profit > 0 ? "+" : ""}₦${Math.round(stats.profit).toLocaleString()}`}
                sub={`ROI ${(stats.roi * 100).toFixed(1)}%`}
                color={stats.profit > 0 ? "text-ds-accent" : stats.profit < 0 ? "text-red-400" : "text-ds-muted"} />
        <Metric label="Streak"
                value={stats.current_streak
                  ? `${stats.current_streak.length}${stats.current_streak.type}`
                  : "—"}
                sub={`Best: ${stats.best_win_streak}W · Worst: ${stats.worst_loss_streak}L`} />
      </section>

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
                      {p.selection || `${p.pick_team} to win`}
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
          {displayed.map((b) => (
            <div key={b.id} className={`card p-3 flex flex-wrap gap-3 items-center border-l-4 ${
              b.status === "win" ? "border-l-ng-green-light"
              : b.status === "loss" ? "border-l-red-500"
              : "border-l-gold/50"
            }`}>
              <div className="flex-1 min-w-0">
                <div className="text-ds-subtle text-xs">
                  {new Date(b.date_placed).toLocaleDateString("en-NG")}
                  {b.source === "bankerai" && <span className="ml-2 text-ds-accent"><Bot size={16} strokeWidth={2} aria-hidden="true" /> BankerAI</span>}
                </div>
                <div className="font-semibold truncate">{b.selection}</div>
                {b.home && (
                  <div className="text-ds-subtle text-xs truncate">
                    {b.home} vs {b.away}
                  </div>
                )}
              </div>
              <div className="text-right shrink-0">
                <div className="text-sm">₦{b.stake.toLocaleString()} @ {b.odds}</div>
                <div className="text-ds-subtle text-xs">
                  potential: ₦{Math.round(b.stake * b.odds).toLocaleString()}
                </div>
              </div>
              <div className="flex gap-1 shrink-0">
                {b.status === "pending" ? (
                  <>
                    <button type="button" onClick={() => handleSettle(b.id, "win")}
                      className="min-h-11 bg-ng-green/20 hover:bg-ng-green/40 text-ds-accent px-3 rounded text-xs font-bold">
                      <Check size={16} strokeWidth={2} aria-hidden="true" /> Won
                    </button>
                    <button type="button" onClick={() => handleSettle(b.id, "loss")}
                      className="min-h-11 bg-red-500/20 hover:bg-red-500/40 text-red-400 px-3 rounded text-xs font-bold">
                      <X size={16} strokeWidth={2} aria-hidden="true" /> Lost
                    </button>
                    <button type="button" onClick={() => handleSettle(b.id, "push")}
                      className="min-h-11 text-ds-subtle hover:text-white px-3 rounded text-xs">
                      Push
                    </button>
                  </>
                ) : (
                  <span className={`px-3 py-1 rounded text-xs font-bold ${
                    b.status === "win" ? "bg-ng-green/20 text-ds-accent"
                    : b.status === "loss" ? "bg-red-500/20 text-red-400"
                    : "bg-neutral-500/20 text-ds-muted"
                  }`}>
                    {b.status.toUpperCase()}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => handleDelete(b.id)}
                  aria-label={pendingDeleteId === b.id ? `Confirm delete ${b.selection}` : `Delete ${b.selection}`}
                  className={
                    pendingDeleteId === b.id
                      ? "min-h-11 min-w-11 bg-danger/20 border border-danger/40 text-danger font-bold px-3 text-xs rounded"
                      : "min-h-11 min-w-11 text-ink-tertiary hover:text-danger px-3 text-xs"
                  }
                  title={pendingDeleteId === b.id ? "Tap again to confirm delete" : "Delete this bet"}
                >
                  {pendingDeleteId === b.id ? "Confirm?" : "×"}
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>

      <div className="text-center text-ds-subtle text-xs pt-8">
        All data stored in your browser only. Not financial advice · 18+ · Play responsibly.
      </div>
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

function AddBetForm({ onSave, picks, initialPick, bankroll }:
  { onSave: (b: Omit<Bet, "id">) => void; picks: Pick[]; initialPick: Pick | null; bankroll: number }) {
  const [selection, setSelection] = useState(initialPick?.selection || (initialPick ? `${initialPick.pick_team} to win` : ""));
  const [odds, setOdds] = useState(initialPick?.book_odds ? String(initialPick.book_odds) : "");
  const [stake, setStake] = useState("");
  const [bookmaker, setBookmaker] = useState("");
  const [notes, setNotes] = useState("");
  const [linkedPick, setLinkedPick] = useState<Pick | null>(initialPick);
  const [formError, setFormError] = useState<string | null>(null);

  function selectPick(p: Pick) {
    setLinkedPick(p);
    setSelection(p.selection || `${p.pick_team} to win`);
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
      league: linkedPick?.league,
      home: linkedPick?.home,
      away: linkedPick?.away,
    });
    setSelection(""); setOdds(""); setStake(""); setBookmaker(""); setNotes(""); setLinkedPick(null); setFormError(null);
  }

  const linkedRecommendation = linkedPick && parseFloat(odds) > 1
    ? kellyRecommendation(linkedPick.pick_prob, parseFloat(odds), bankroll, "quarter")
    : null;

  return (
    <form onSubmit={submit} className="card p-6 space-y-4" noValidate>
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
                {p.flag} {p.selection || p.pick_team} · fair {p.fair_odds.toFixed(2)}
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
