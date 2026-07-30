"use client";

import { Bot, Calculator, Check, ClipboardList, X } from "lucide-react";

import { useEffect, useMemo, useState } from "react";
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
    setBankroll(amount);
    saveBankroll(amount);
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
          Log every bet you place. We compute your real P&amp;L, ROI, and win
          rate. Then we show what the model would have done with the same slate
          using Kelly staking. Data lives in your browser only.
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
          />
          <div className="text-ds-subtle text-xs mt-1">
            Sets your Kelly-recommended stake sizes below.
          </div>
        </div>
        <button
          onClick={() => setShowAdd((s) => !s)}
          className="bg-ds-accent text-ds-accent-fg hover:brightness-[1.08] px-4 py-2 rounded-md font-semibold"
        >
          {showAdd ? "Close" : "Log a bet"}
        </button>
      </section>

      {showAdd && <AddBetForm onSave={handleLog} picks={picks} />}

      {/* Big metrics */}
      <section className="grid md:grid-cols-4 gap-4">
        <Metric label="Total bets"    value={String(stats.total_bets)}
                sub={`${stats.pending} pending · ${stats.settled_bets} settled`} />
        <Metric label="Win rate"      value={`${(stats.win_rate * 100).toFixed(1)}%`}
                sub={`${stats.wins}W · ${stats.losses}L`}
                color={stats.win_rate >= 0.5 ? "text-ds-accent" : "text-ds-muted"} />
        <Metric label="Profit"
                value={`${stats.profit >= 0 ? "+" : ""}₦${Math.round(stats.profit).toLocaleString()}`}
                sub={`ROI ${(stats.roi * 100).toFixed(1)}%`}
                color={stats.profit >= 0 ? "text-ds-accent" : "text-red-400"} />
        <Metric label="Streak"
                value={stats.current_streak
                  ? `${stats.current_streak.length}${stats.current_streak.type}`
                  : "—"}
                sub={`Best: ${stats.best_win_streak}W · Worst: ${stats.worst_loss_streak}L`} />
      </section>

      {/* You vs Model */}
      <section className="card p-6">
        <div className="text-ds-subtle text-xs uppercase tracking-widest mb-2">You vs BankerAI (Kelly)</div>
        <div className="grid md:grid-cols-3 gap-6 items-center">
          <div>
            <div className="text-lg text-ds-muted">Your P&amp;L</div>
            <div className={`text-3xl font-extrabold ${stats.profit >= 0 ? "text-ds-accent" : "text-red-400"}`}>
              {stats.profit >= 0 ? "+" : ""}₦{Math.round(stats.profit).toLocaleString()}
            </div>
          </div>
          <div className="text-center">
            <div className={`text-3xl font-bold ${you_vs_model_delta >= 0 ? "text-ds-accent" : "text-red-400"}`}>
              {you_vs_model_delta >= 0 ? "+" : ""}₦{Math.round(you_vs_model_delta).toLocaleString()}
            </div>
            <div className="text-xs text-ds-subtle uppercase tracking-widest mt-1">
              {you_vs_model_delta >= 0 ? "You're beating the model" : "Model would have done better"}
            </div>
          </div>
          <div className="text-right">
            <div className="text-lg text-ds-muted">Model (¼ Kelly)</div>
            <div className={`text-3xl font-extrabold ${shadow.profit >= 0 ? "text-ds-accent" : "text-red-400"}`}>
              {shadow.profit >= 0 ? "+" : ""}₦{Math.round(shadow.profit).toLocaleString()}
            </div>
          </div>
        </div>
        <div className="text-ds-subtle text-xs mt-4 text-center">
          Shadow calc: what would have happened if you'd Quarter-Kelly-staked
          every BankerAI-sourced pick you logged.
        </div>
      </section>

      {/* Kelly recommendations */}
      <section>
        <h2 className="text-xl font-semibold mb-2"><Calculator size={16} strokeWidth={2} aria-hidden="true" /> Kelly stakes for this weekend's picks</h2>
        <p className="text-ds-subtle text-sm mb-4">
          For each upcoming pick, we compute the optimal stake given your
          bankroll of ₦{bankroll.toLocaleString()} and the model's probability.
        </p>
        <div className="grid md:grid-cols-2 gap-3">
          {picks.slice(0, 8).map((p, i) => {
            const rec = kellyRecommendation(p.pick_prob, p.fair_odds, bankroll, "quarter");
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
                    <div className="text-ds-accent text-xs">@ {p.fair_odds}</div>
                  </div>
                </div>
                <div className="flex justify-between gap-3 mt-3 pt-3 border-t border-bg-border text-sm">
                  <div>
                    <div className="text-ds-subtle text-xs">¼ Kelly</div>
                    <div className="font-bold">₦{rec.suggested_stake.toLocaleString()}</div>
                  </div>
                  <div className="text-center">
                    <div className="text-ds-subtle text-xs">Full Kelly</div>
                    <div className="text-ds-muted text-xs">
                      ₦{Math.round(rec.full * bankroll).toLocaleString()}
                      {rec.cap_applied && <span className="text-ds-warn ml-1">(capped)</span>}
                    </div>
                  </div>
                  <div className="text-right">
                    <button
                      onClick={() => handleLog({
                        date_placed: new Date().toISOString(),
                        league: p.league, home: p.home, away: p.away,
                        selection: p.selection || `${p.pick_team} to win`,
                        odds: p.fair_odds, stake: rec.suggested_stake,
                        pick_prob: p.pick_prob, source: "bankerai",
                        status: "pending",
                      })}
                      className="bg-ng-green/20 hover:bg-ng-green/40 border border-ng-green/40 text-ds-accent px-2 py-1 rounded text-xs font-semibold"
                    >
                      + Log ₦{rec.suggested_stake.toLocaleString()}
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
          <div className="flex bg-bg-card border border-bg-border rounded overflow-hidden text-sm">
            {(["all", "pending", "settled"] as const).map((f) => (
              <button key={f} onClick={() => setFilter(f)}
                className={`px-3 py-1 ${filter === f ? "bg-ds-accent text-ds-accent-fg" : "text-ds-muted"}`}>
                {f}
              </button>
            ))}
          </div>
        </div>

        {bets.length === 0 && (
          <div className="card p-6 text-center text-ds-subtle">
            No bets logged yet. Click "Log a bet" or use one of the "+ Log ₦…"
            buttons above to start tracking.
          </div>
        )}

        <div className="space-y-2">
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
                    <button onClick={() => handleSettle(b.id, "win")}
                      className="bg-ng-green/20 hover:bg-ng-green/40 text-ds-accent px-3 py-1 rounded text-xs font-bold">
                      <Check size={16} strokeWidth={2} aria-hidden="true" /> Won
                    </button>
                    <button onClick={() => handleSettle(b.id, "loss")}
                      className="bg-red-500/20 hover:bg-red-500/40 text-red-400 px-3 py-1 rounded text-xs font-bold">
                      <X size={16} strokeWidth={2} aria-hidden="true" /> Lost
                    </button>
                    <button onClick={() => handleSettle(b.id, "push")}
                      className="text-ds-subtle hover:text-white px-2 py-1 rounded text-xs">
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
                  onClick={() => handleDelete(b.id)}
                  className={
                    pendingDeleteId === b.id
                      ? "bg-danger/20 border border-danger/40 text-danger font-bold px-2 text-xs rounded"
                      : "text-ink-tertiary hover:text-danger px-2 text-xs"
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

function AddBetForm({ onSave, picks }:
  { onSave: (b: Omit<Bet, "id">) => void; picks: Pick[] }) {
  const [selection, setSelection] = useState("");
  const [odds, setOdds] = useState("");
  const [stake, setStake] = useState("");
  const [bookmaker, setBookmaker] = useState("");
  const [notes, setNotes] = useState("");
  const [linkedPick, setLinkedPick] = useState<Pick | null>(null);

  function submit() {
    const o = parseFloat(odds);
    const s = parseFloat(stake);
    if (!selection.trim() || !o || !s) return;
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
    setSelection(""); setOdds(""); setStake(""); setBookmaker(""); setNotes(""); setLinkedPick(null);
  }

  return (
    <div className="card p-6 space-y-4">
      <div className="grid md:grid-cols-2 gap-3">
        <div className="md:col-span-2">
          <label htmlFor="bet-selection" className="block text-ds-muted text-xs mb-1">
            Selection *
            {linkedPick && (
              <button onClick={() => setLinkedPick(null)}
                className="ml-2 text-ds-warn hover:underline text-xs">
                (unlink from BankerAI pick)
              </button>
            )}
          </label>
          <input
            id="bet-selection"
            value={selection}
            onChange={(e) => setSelection(e.target.value)}
            placeholder="Man City to win, Over 2.5, …"
            className="w-full bg-bg-dark border border-bg-border rounded-md px-3 py-2 text-sm"
          />
        </div>
        <div>
          <label htmlFor="bet-odds" className="block text-ds-muted text-xs mb-1">Odds *</label>
          <input id="bet-odds" type="number" value={odds} onChange={(e) => setOdds(e.target.value)}
            placeholder="1.50" step={0.01} min={1.01}
            className="w-full bg-bg-dark border border-bg-border rounded-md px-3 py-2 text-sm" />
        </div>
        <div>
          <label htmlFor="bet-stake" className="block text-ds-muted text-xs mb-1">Stake (₦) *</label>
          <input id="bet-stake" type="number" value={stake} onChange={(e) => setStake(e.target.value)}
            placeholder="1000" step={100} min={0}
            className="w-full bg-bg-dark border border-bg-border rounded-md px-3 py-2 text-sm" />
        </div>
        <div>
          <label htmlFor="bet-book" className="block text-ds-muted text-xs mb-1">Bookmaker</label>
          <input id="bet-book" value={bookmaker} onChange={(e) => setBookmaker(e.target.value)}
            placeholder="Bet9ja, BetKing, …"
            className="w-full bg-bg-dark border border-bg-border rounded-md px-3 py-2 text-sm" />
        </div>
        <div>
          <label htmlFor="bet-notes" className="block text-ds-muted text-xs mb-1">Notes</label>
          <input id="bet-notes" value={notes} onChange={(e) => setNotes(e.target.value)}
            placeholder="Reason, gut call, etc."
            className="w-full bg-bg-dark border border-bg-border rounded-md px-3 py-2 text-sm" />
        </div>
      </div>

      {picks.length > 0 && !linkedPick && (
        <div>
          <div className="text-ds-subtle text-xs mb-2">Or pick one from BankerAI:</div>
          <div className="flex flex-wrap gap-2">
            {picks.slice(0, 5).map((p, i) => (
              <button key={i}
                onClick={() => {
                  setLinkedPick(p);
                  setSelection(p.selection || `${p.pick_team} to win`);
                  setOdds(String(p.fair_odds));
                }}
                className="bg-bg-dark border border-bg-border hover:border-ng-green text-xs px-3 py-2 rounded-md">
                {p.flag} {p.selection || p.pick_team} @ {p.fair_odds}
              </button>
            ))}
          </div>
        </div>
      )}

      <button onClick={submit}
        className="bg-ds-accent text-ds-accent-fg hover:brightness-[1.08] px-6 py-2 rounded-md font-semibold">
        Save bet
      </button>
    </div>
  );
}
