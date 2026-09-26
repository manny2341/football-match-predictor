/**
 * Personal bet tracker — localStorage-backed.
 *
 * Each user logs their real bets and outcomes. We compute:
 *   · running P&L and ROI
 *   · win rate and current streak
 *   · shadow "would-have-been" P&L had they used Kelly staking on
 *     model-sourced picks (the retention hook)
 *
 * When the FastAPI backend is deployed later, this becomes a server
 * table with the exact same shape.
 */

export type BetStatus = "pending" | "win" | "loss" | "push";
export type BetSource = "bankerai" | "custom";

export interface Bet {
  id: string;
  date_placed: string;              // ISO
  league?: string;
  home?: string;
  away?: string;
  selection: string;                // "Man City to win", "Over 2.5"
  odds: number;
  stake: number;                    // ₦ actually staked
  pick_prob?: number;               // model probability at time of bet (0-1)
  source: BetSource;
  status: BetStatus;
  date_settled?: string;            // ISO
  bookmaker?: string;               // "Bet9ja", "BetKing", …
  notes?: string;
}

const KEY_BETS = "bankerai_bets";
const KEY_BANKROLL = "bankerai_bankroll";

/* ---------- Bets ---------- */

export function loadBets(): Bet[] {
  if (typeof window === "undefined") return [];
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(KEY_BETS) || "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isValidBet);
  }
  catch { return []; }
}

export function saveBet(b: Omit<Bet, "id">): Bet {
  const bet: Bet = { ...b, id: cryptoUUID() };
  const list = loadBets();
  list.push(bet);
  localStorage.setItem(KEY_BETS, JSON.stringify(list));
  return bet;
}

export function updateBetStatus(id: string, status: BetStatus): Bet | null {
  const list = loadBets();
  const idx = list.findIndex((b) => b.id === id);
  if (idx < 0) return null;
  list[idx] = { ...list[idx], status, date_settled: new Date().toISOString() };
  localStorage.setItem(KEY_BETS, JSON.stringify(list));
  return list[idx];
}

export function deleteBet(id: string): void {
  const list = loadBets().filter((b) => b.id !== id);
  localStorage.setItem(KEY_BETS, JSON.stringify(list));
}

/* ---------- Bankroll ---------- */

export function loadBankroll(): number {
  if (typeof window === "undefined") return 10_000;
  const raw = localStorage.getItem(KEY_BANKROLL);
  const parsed = raw ? parseFloat(raw) : 10_000;
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 10_000;
}

export function saveBankroll(amount: number): void {
  if (typeof window === "undefined") return;
  if (!Number.isFinite(amount)) return;
  localStorage.setItem(KEY_BANKROLL, String(Math.min(1_000_000_000_000, Math.max(0, amount))));
}

/* ---------- Stats ---------- */

export interface Stats {
  total_bets: number;
  settled_bets: number;
  wins: number;
  losses: number;
  pushes: number;
  pending: number;
  total_staked: number;
  total_returned: number;              // stake × odds on wins + stake on pushes
  profit: number;                      // total_returned - total_staked
  roi: number;                          // profit / total_staked
  win_rate: number;                     // wins / settled
  current_streak: { type: "W" | "L"; length: number } | null;
  best_win_streak: number;
  worst_loss_streak: number;
  by_source: {
    bankerai: SourceStats;
    custom: SourceStats;
  };
}

export interface SourceStats {
  n: number;
  staked: number;
  profit: number;
  roi: number;
  win_rate: number;
}

function emptySource(): SourceStats {
  return { n: 0, staked: 0, profit: 0, roi: 0, win_rate: 0 };
}

export function computeStats(bets: Bet[]): Stats {
  const settled = bets.filter((b) => b.status !== "pending");
  const wins    = settled.filter((b) => b.status === "win");
  const losses  = settled.filter((b) => b.status === "loss");
  const pushes  = settled.filter((b) => b.status === "push");

  const total_staked = settled.reduce((s, b) => s + b.stake, 0);
  const total_returned = settled.reduce((s, b) => {
    if (b.status === "win")  return s + b.stake * b.odds;
    if (b.status === "push") return s + b.stake;
    return s;
  }, 0);
  const profit = total_returned - total_staked;

  // Streaks — chronological
  const chrono = [...settled].sort((a, b) =>
    (a.date_settled || a.date_placed).localeCompare(b.date_settled || b.date_placed),
  );
  let curW = 0, curL = 0, bestW = 0, worstL = 0;
  for (const b of chrono) {
    if (b.status === "win") { curW++; bestW = Math.max(bestW, curW); curL = 0; }
    else if (b.status === "loss") { curL++; worstL = Math.max(worstL, curL); curW = 0; }
    // pushes reset neither
  }
  // A push is neither a win nor a loss and must not turn a live win streak
  // into a zero-length loss streak. Look back to the last decided bet.
  const decisive = chrono.filter((b) => b.status === "win" || b.status === "loss");
  const last = decisive[decisive.length - 1];
  const current_streak = last
    ? {
        type: (last.status === "win" ? "W" : "L") as "W" | "L",
        length: last.status === "win" ? curW : curL,
      }
    : null;

  const bySource = (src: BetSource): SourceStats => {
    const list = settled.filter((b) => b.source === src);
    const staked = list.reduce((s, b) => s + b.stake, 0);
    const ret = list.reduce((s, b) => {
      if (b.status === "win")  return s + b.stake * b.odds;
      if (b.status === "push") return s + b.stake;
      return s;
    }, 0);
    const pft = ret - staked;
    return {
      n: list.length,
      staked,
      profit: pft,
      roi: staked ? pft / staked : 0,
      win_rate: (list.length - list.filter((b) => b.status === "push").length)
        ? list.filter((b) => b.status === "win").length
          / (list.length - list.filter((b) => b.status === "push").length)
        : 0,
    };
  };

  return {
    total_bets: bets.length,
    settled_bets: settled.length,
    wins: wins.length,
    losses: losses.length,
    pushes: pushes.length,
    pending: bets.length - settled.length,
    total_staked,
    total_returned,
    profit,
    roi: total_staked ? profit / total_staked : 0,
    win_rate: (wins.length + losses.length) ? wins.length / (wins.length + losses.length) : 0,
    current_streak,
    best_win_streak: bestW,
    worst_loss_streak: worstL,
    by_source: {
      bankerai: bySource("bankerai"),
      custom: bySource("custom"),
    },
  };
}

/* ---------- Shadow P&L: what if you'd Kelly-staked every BankerAI pick ---------- */

/**
 * Given historical bets from BankerAI and a starting bankroll, replay them
 * with Kelly staking. Returns the theoretical bankroll change so we can show
 * "you would have made X if you had followed the model with Kelly".
 */
export function shadowKellyPnL(bets: Bet[], startingBankroll: number, kellyFraction = 0.25): {
  end_bankroll: number;
  profit: number;
  roi: number;
  n: number;
} {
  const ai = bets.filter((b) => b.source === "bankerai" && b.status !== "pending" && b.pick_prob);
  let bankroll = startingBankroll;
  let totalStaked = 0;
  for (const b of ai) {
    const p = b.pick_prob || 0;
    const bOdds = b.odds - 1;
    const rawK = bOdds > 0 ? (p * b.odds - 1) / bOdds : 0;
    const k = Math.max(0, rawK) * kellyFraction;
    const stake = Math.min(bankroll * k, bankroll * 0.10);   // 10% cap
    if (stake <= 0) continue;
    totalStaked += stake;
    if (b.status === "win")  bankroll = bankroll - stake + stake * b.odds;
    else if (b.status === "loss") bankroll -= stake;
  }
  return {
    end_bankroll: bankroll,
    profit: bankroll - startingBankroll,
    roi: totalStaked ? (bankroll - startingBankroll) / totalStaked : 0,
    n: ai.length,
  };
}

/* ---------- Utilities ---------- */

function cryptoUUID(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return Math.random().toString(36).slice(2) + Date.now().toString(36);
  }
}

function isValidBet(value: unknown): value is Bet {
  if (!value || typeof value !== "object") return false;
  const bet = value as Partial<Bet>;
  return typeof bet.id === "string"
    && typeof bet.date_placed === "string"
    && typeof bet.selection === "string"
    && bet.selection.trim().length > 0
    && typeof bet.odds === "number"
    && Number.isFinite(bet.odds)
    && bet.odds > 1
    && typeof bet.stake === "number"
    && Number.isFinite(bet.stake)
    && bet.stake > 0
    && ["pending", "win", "loss", "push"].includes(String(bet.status))
    && ["bankerai", "custom"].includes(String(bet.source));
}
