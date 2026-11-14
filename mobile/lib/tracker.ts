import AsyncStorage from "@react-native-async-storage/async-storage";
import { trackerStorageKey } from "@/lib/trackerIdentity";

export type BetStatus = "pending" | "win" | "loss" | "push";
export type BetSource = "bankerai" | "custom";

export interface Bet {
  id: string;
  date_placed: string;
  league?: string;
  home?: string;
  away?: string;
  selection: string;
  odds: number;
  stake: number;
  pick_prob?: number;
  source: BetSource;
  status: BetStatus;
  date_settled?: string;
  bookmaker?: string;
  notes?: string;
}

const KEY_BETS = "bankerai_bets";
const KEY_BANKROLL = "bankerai_bankroll";

export async function loadBets(ownerId: string): Promise<Bet[]> {
  try { return JSON.parse((await AsyncStorage.getItem(trackerStorageKey(KEY_BETS, ownerId))) || "[]"); }
  catch { return []; }
}

export async function saveBet(ownerId: string, b: Omit<Bet, "id">): Promise<Bet> {
  const bet: Bet = { ...b, id: Math.random().toString(36).slice(2) + Date.now().toString(36) };
  const list = await loadBets(ownerId);
  list.push(bet);
  await AsyncStorage.setItem(trackerStorageKey(KEY_BETS, ownerId), JSON.stringify(list));
  return bet;
}

export async function updateBetStatus(ownerId: string, id: string, status: BetStatus): Promise<void> {
  const list = await loadBets(ownerId);
  const i = list.findIndex((b) => b.id === id);
  if (i < 0) return;
  list[i] = { ...list[i], status, date_settled: new Date().toISOString() };
  await AsyncStorage.setItem(trackerStorageKey(KEY_BETS, ownerId), JSON.stringify(list));
}

export async function deleteBet(ownerId: string, id: string): Promise<void> {
  const list = (await loadBets(ownerId)).filter((b) => b.id !== id);
  await AsyncStorage.setItem(trackerStorageKey(KEY_BETS, ownerId), JSON.stringify(list));
}

export async function loadBankroll(ownerId: string): Promise<number> {
  const raw = await AsyncStorage.getItem(trackerStorageKey(KEY_BANKROLL, ownerId));
  return raw ? parseFloat(raw) : 10_000;
}

export async function saveBankroll(ownerId: string, amount: number): Promise<void> {
  await AsyncStorage.setItem(trackerStorageKey(KEY_BANKROLL, ownerId), String(Math.max(0, amount)));
}

export interface Stats {
  total_bets: number;
  settled_bets: number;
  wins: number;
  losses: number;
  pending: number;
  total_staked: number;
  profit: number;
  roi: number;
  win_rate: number;
  current_streak: { type: "W" | "L"; length: number } | null;
}

export function computeStats(bets: Bet[]): Stats {
  const settled = bets.filter((b) => b.status !== "pending");
  const wins = settled.filter((b) => b.status === "win");
  const losses = settled.filter((b) => b.status === "loss");
  const total_staked = settled.reduce((s, b) => s + b.stake, 0);
  const total_returned = settled.reduce((s, b) => {
    if (b.status === "win") return s + b.stake * b.odds;
    if (b.status === "push") return s + b.stake;
    return s;
  }, 0);
  const profit = total_returned - total_staked;

  const chrono = [...settled].sort((a, b) =>
    (a.date_settled || a.date_placed).localeCompare(b.date_settled || b.date_placed),
  );
  let curW = 0, curL = 0;
  for (const b of chrono) {
    if (b.status === "win") { curW++; curL = 0; }
    else if (b.status === "loss") { curL++; curW = 0; }
  }
  const last = chrono[chrono.length - 1];
  const current_streak = last
    ? { type: (last.status === "win" ? "W" : "L") as "W" | "L", length: last.status === "win" ? curW : curL }
    : null;

  return {
    total_bets: bets.length,
    settled_bets: settled.length,
    wins: wins.length,
    losses: losses.length,
    pending: bets.length - settled.length,
    total_staked,
    profit,
    roi: total_staked ? profit / total_staked : 0,
    win_rate: settled.length ? wins.length / settled.length : 0,
    current_streak,
  };
}

export function kellyRecommendation(
  probability: number, odds: number, bankroll: number,
  fraction: "quarter" | "half" | "full" = "quarter",
): { suggested_stake: number; full: number; edge_pct: number } {
  const b = odds - 1;
  const rawKelly = b > 0 ? (probability * odds - 1) / b : 0;
  const full = Math.max(0, rawKelly);
  const factor = { quarter: 0.25, half: 0.5, full: 1.0 }[fraction];
  const capped = Math.min(full * factor, 0.10);
  return {
    suggested_stake: Math.round(capped * bankroll),
    full,
    edge_pct: probability * odds - 1,
  };
}
