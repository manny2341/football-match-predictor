/**
 * Personal bet tracker calculations plus the one-time browser-data bridge.
 *
 * Each user logs their real bets and outcomes. We compute:
 *   · running P&L and ROI
 *   · win rate and current streak
 *   · shadow "would-have-been" P&L had they used Kelly staking on
 *     model-sourced picks (the retention hook)
 *
 * Signed-in accounts use the FastAPI tracker. Local storage remains only so
 * existing browser-only records can be imported without losing customer data.
 */

export type BetStatus = "pending" | "win" | "loss" | "push";
export type BetSource = "bankerai" | "custom";

export interface Bet {
  id: string;
  date_placed: string;              // ISO
  match_date?: string;              // scheduled fixture ISO
  league?: string;
  home?: string;
  away?: string;
  pick_label?: string;              // gradable model label, e.g. H or O2.5
  market?: string;
  selection: string;                // "Man City to win", "Over 2.5"
  odds: number;
  stake: number;                    // ₦ actually staked
  pick_prob?: number;               // model probability at time of bet (0-1)
  fair_odds?: number;               // model price at time of bet
  source: BetSource;
  status: BetStatus;
  date_settled?: string;            // ISO
  outcome_source?: "manual" | "official_result" | "import";
  bookmaker?: string;               // "Bet9ja", "BetKing", …
  notes?: string;
}

const KEY_BETS = "bankerai_bets";
const KEY_BANKROLL = "bankerai_bankroll";

export interface LocalTrackerSnapshot {
  bets: Bet[];
  /** null means the customer never saved a browser bankroll. */
  bankroll: number | null;
}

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

export function loadLocalTrackerSnapshot(): LocalTrackerSnapshot {
  if (typeof window === "undefined") return { bets: [], bankroll: null };
  const raw = localStorage.getItem(KEY_BANKROLL);
  const parsed = raw == null ? null : Number(raw);
  return {
    bets: loadBets(),
    bankroll: parsed != null && Number.isFinite(parsed) && parsed >= 0 ? parsed : null,
  };
}

export function saveBet(b: Omit<Bet, "id">): Bet {
  const bet: Bet = { ...b, id: cryptoUUID() };
  const list = loadBets();
  list.push(bet);
  localStorage.setItem(KEY_BETS, JSON.stringify(list));
  return bet;
}

export function replaceLocalBets(bets: Bet[]): void {
  if (typeof window === "undefined") return;
  localStorage.setItem(KEY_BETS, JSON.stringify(bets.filter(isValidBet)));
}

export function clearLocalTracker(): void {
  if (typeof window === "undefined") return;
  localStorage.removeItem(KEY_BETS);
  localStorage.removeItem(KEY_BANKROLL);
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

/* ---------- Exposure, drawdown and portable backup ---------- */

export interface TrackerBreakdown {
  label: string;
  bets: number;
  staked: number;
  profit: number;
}

export interface TrackerInsights {
  current_open_stake: number;
  current_open_fraction: number;
  max_drawdown: number;
  curve: { date: string; value: number }[];
  by_league: TrackerBreakdown[];
  by_market: TrackerBreakdown[];
  by_bookmaker: TrackerBreakdown[];
}

function profitFor(bet: Bet): number {
  if (bet.status === "win") return bet.stake * (bet.odds - 1);
  if (bet.status === "loss") return -bet.stake;
  return 0;
}

function breakdown(bets: Bet[], key: (bet: Bet) => string): TrackerBreakdown[] {
  const rows = new Map<string, TrackerBreakdown>();
  for (const bet of bets.filter((row) => row.status !== "pending")) {
    const label = key(bet) || "Not recorded";
    const current = rows.get(label) || { label, bets: 0, staked: 0, profit: 0 };
    current.bets += 1;
    current.staked += bet.stake;
    current.profit += profitFor(bet);
    rows.set(label, current);
  }
  return [...rows.values()]
    .sort((a, b) => b.bets - a.bets || b.profit - a.profit)
    .slice(0, 12);
}

export function computeTrackerInsights(bets: Bet[], startingBankroll: number): TrackerInsights {
  const settled = bets
    .filter((bet) => bet.status !== "pending")
    .sort((a, b) => (a.date_settled || a.date_placed).localeCompare(b.date_settled || b.date_placed));
  let value = startingBankroll;
  let peak = startingBankroll;
  let maxDrawdown = 0;
  const curve = settled.map((bet) => {
    value += profitFor(bet);
    peak = Math.max(peak, value);
    maxDrawdown = Math.max(maxDrawdown, peak - value);
    return { date: bet.date_settled || bet.date_placed, value };
  });
  const currentOpenStake = bets
    .filter((bet) => bet.status === "pending")
    .reduce((total, bet) => total + bet.stake, 0);
  return {
    current_open_stake: currentOpenStake,
    current_open_fraction: startingBankroll > 0 ? currentOpenStake / startingBankroll : 0,
    max_drawdown: maxDrawdown,
    curve,
    by_league: breakdown(bets, (bet) => bet.league || "Not recorded"),
    by_market: breakdown(bets, (bet) => bet.market || "Not recorded"),
    by_bookmaker: breakdown(bets, (bet) => bet.bookmaker || "Not recorded"),
  };
}

const CSV_COLUMNS: (keyof Bet)[] = [
  "id", "date_placed", "match_date", "league", "home", "away", "pick_label", "market",
  "selection", "odds", "stake", "pick_prob", "fair_odds", "source", "status",
  "date_settled", "outcome_source", "bookmaker", "notes",
];

function csvCell(value: unknown): string {
  let text = value == null ? "" : String(value);
  // Spreadsheet programs can evaluate cells beginning with these characters.
  // Prefix user-controlled text so a backup cannot become a formula payload.
  if (/^[=+\-@]/.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}

export function betsToCsv(bets: Bet[]): string {
  return [
    CSV_COLUMNS.join(","),
    ...bets.map((bet) => CSV_COLUMNS.map((column) => csvCell(bet[column])).join(",")),
  ].join("\n");
}

function parseCsvRows(input: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let index = 0; index < input.length; index += 1) {
    const char = input[index];
    if (quoted && char === '"' && input[index + 1] === '"') {
      cell += '"'; index += 1; continue;
    }
    if (char === '"') { quoted = !quoted; continue; }
    if (!quoted && char === ",") { row.push(cell); cell = ""; continue; }
    if (!quoted && (char === "\n" || char === "\r")) {
      if (char === "\r" && input[index + 1] === "\n") index += 1;
      row.push(cell); cell = "";
      if (row.some((value) => value !== "")) rows.push(row);
      row = [];
      continue;
    }
    cell += char;
  }
  row.push(cell);
  if (row.some((value) => value !== "")) rows.push(row);
  return rows;
}

export function betsFromCsv(input: string): { bets: Bet[]; rejected: number } {
  const rows = parseCsvRows(input);
  if (rows.length < 2) return { bets: [], rejected: 0 };
  const header = rows[0];
  if (!CSV_COLUMNS.every((column) => header.includes(column))) {
    throw new Error("This is not a BankerAI tracker CSV export.");
  }
  const number = (value: string): number | undefined => value === "" ? undefined : Number(value);
  // Exports prefix formula-looking text with an apostrophe for spreadsheet
  // safety. Remove only that exact protection marker on a BankerAI round trip.
  const text = (value: string): string => /^'[=+\-@]/.test(value) ? value.slice(1) : value;
  const bets: Bet[] = [];
  let rejected = 0;
  for (const cells of rows.slice(1)) {
    const raw = Object.fromEntries(header.map((column, index) => [column, cells[index] || ""]));
    const candidate: Bet = {
      id: raw.id || cryptoUUID(),
      date_placed: raw.date_placed,
      match_date: raw.match_date || undefined,
      league: raw.league ? text(raw.league) : undefined,
      home: raw.home ? text(raw.home) : undefined,
      away: raw.away ? text(raw.away) : undefined,
      pick_label: raw.pick_label ? text(raw.pick_label) : undefined,
      market: raw.market ? text(raw.market) : undefined,
      selection: text(raw.selection),
      odds: number(raw.odds) || 0,
      stake: number(raw.stake) || 0,
      pick_prob: number(raw.pick_prob),
      fair_odds: number(raw.fair_odds),
      source: raw.source === "bankerai" ? "bankerai" : "custom",
      status: (["pending", "win", "loss", "push"].includes(raw.status) ? raw.status : "pending") as BetStatus,
      date_settled: raw.date_settled || undefined,
      outcome_source: (["manual", "official_result", "import"].includes(raw.outcome_source)
        ? raw.outcome_source : undefined) as Bet["outcome_source"],
      bookmaker: raw.bookmaker ? text(raw.bookmaker) : undefined,
      notes: raw.notes ? text(raw.notes) : undefined,
    };
    if (isValidBet(candidate)) bets.push(candidate); else rejected += 1;
  }
  return { bets, rejected };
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
