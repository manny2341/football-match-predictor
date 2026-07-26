/**
 * API client with static-JSON fallback for offline / prototype mode.
 *
 * Strategy:
 *   1. Try the live FastAPI (from expo config `extra.apiUrl`).
 *   2. On failure, fall back to bundled JSON under mobile/data/.
 *   3. Cache signup / feedback in AsyncStorage when the API is offline.
 *
 * This lets testers explore the whole app via Expo Go even before the
 * backend is deployed.
 */
import Constants from "expo-constants";
import AsyncStorage from "@react-native-async-storage/async-storage";

// Bundled fallback data (Metro bundler inlines JSON imports).
import leagues from "@/data/leagues.json";
import teamsE0 from "@/data/teams-E0.json";
import teamsSP1 from "@/data/teams-SP1.json";
import teamsD1 from "@/data/teams-D1.json";
import teamsI1 from "@/data/teams-I1.json";
import teamsF1 from "@/data/teams-F1.json";
import teamsN1 from "@/data/teams-N1.json";
import teamsP1 from "@/data/teams-P1.json";
import teamsE1 from "@/data/teams-E1.json";
import teamsSC0 from "@/data/teams-SC0.json";
import teamsB1 from "@/data/teams-B1.json";
import teamsT1 from "@/data/teams-T1.json";
import teamsMLS from "@/data/teams-MLS.json";
import picksBacktest from "@/data/picks-backtest.json";
import picksUpcoming from "@/data/picks-upcoming.json";
import leaderboard from "@/data/leaderboard.json";
import samplePredict from "@/data/sample-predict.json";
import predictMCArs from "@/data/predict-E0_Man_City_Arsenal.json";
import predictArsMC from "@/data/predict-E0_Arsenal_Man_City.json";
import predictLivMU from "@/data/predict-E0_Liverpool_Man_United.json";
import predictCheTot from "@/data/predict-E0_Chelsea_Tottenham.json";
import predictBarRM from "@/data/predict-SP1_Barcelona_Real_Madrid.json";
import predictRMBar from "@/data/predict-SP1_Real_Madrid_Barcelona.json";
import predictBayDor from "@/data/predict-D1_Bayern_Munich_Dortmund.json";
import predictIntJuv from "@/data/predict-I1_Inter_Juventus.json";
import predictRomLaz from "@/data/predict-I1_Roma_Lazio.json";
import predictPSGMar from "@/data/predict-F1_Paris_SG_Marseille.json";

const extra = (Constants.expoConfig?.extra || {}) as { apiUrl?: string };
const API_BASE = extra.apiUrl || "http://localhost:8080";

const TEAMS_MAP: Record<string, string[]> = {
  E0: teamsE0, SP1: teamsSP1, D1: teamsD1, I1: teamsI1,
  F1: teamsF1, N1: teamsN1, P1: teamsP1, E1: teamsE1,
  SC0: teamsSC0, B1: teamsB1, T1: teamsT1, MLS: teamsMLS,
};

const PREDICT_MAP: Record<string, any> = {
  "E0_Man_City_Arsenal":     predictMCArs,
  "E0_Arsenal_Man_City":      predictArsMC,
  "E0_Liverpool_Man_United":  predictLivMU,
  "E0_Chelsea_Tottenham":     predictCheTot,
  "SP1_Barcelona_Real_Madrid": predictBarRM,
  "SP1_Real_Madrid_Barcelona": predictRMBar,
  "D1_Bayern_Munich_Dortmund": predictBayDor,
  "I1_Inter_Juventus":         predictIntJuv,
  "I1_Roma_Lazio":             predictRomLaz,
  "F1_Paris_SG_Marseille":     predictPSGMar,
};

// Cache the API-up state per app-launch to avoid hammering it.
let apiUpCache: boolean | null = null;

async function isApiUp(): Promise<boolean> {
  if (apiUpCache !== null) return apiUpCache;
  try {
    const ctrl = new AbortController();
    const timeout = setTimeout(() => ctrl.abort(), 2500);
    const r = await fetch(`${API_BASE}/`, { signal: ctrl.signal });
    clearTimeout(timeout);
    apiUpCache = r.ok;
  } catch {
    apiUpCache = false;
  }
  return apiUpCache;
}

export async function isPrototypeMode(): Promise<boolean> {
  return !(await isApiUp());
}

async function apiOrFallback<T>(path: string, fallback: T, init?: RequestInit): Promise<T> {
  if (await isApiUp()) {
    try {
      const r = await fetch(`${API_BASE}${path}`, {
        ...init,
        headers: { "Content-Type": "application/json", ...(init?.headers || {}) },
      });
      if (r.ok) return r.json();
    } catch { /* fall through */ }
  }
  return fallback;
}

// ---- Types -----------------------------------------------------------------
export interface League {
  code: string;
  name: string;
  country: string;
  flag: string;
  /** Placeholder league listed in the UI but not yet predictable. */
  coming_soon?: boolean;
}
export interface Pick {
  league: string; league_name: string; flag: string; date: string | null;
  home: string; away: string;
  pick_team: string; pick_label: string;
  market?: string;
  selection?: string;
  pick_prob: number; fair_odds: number; book_odds: number | null;
  edge: number; confidence: number;
  expected_score: { home: number; away: number };
  actual_score: { home: number; away: number } | null;
  correct: boolean | null;
  reasons: string[];
}
export interface Leaderboard {
  total: number; correct: number; rate: number;
  per_league: {
    league: string; flag: string; name: string;
    correct: number; n: number; rate: number; avg_conf: number;
  }[];
  per_bucket: { label: string; n: number; correct: number; rate: number }[];
}

// ---- Public API ------------------------------------------------------------
export const api = {
  leagues:     () => apiOrFallback<League[]>("/leagues", leagues as League[]),

  teams:       (league: string) => apiOrFallback<string[]>(
                 `/teams?league=${league}`, TEAMS_MAP[league] || [],
               ),

  predict:     async (payload: { league: string; home: string; away: string }) => {
                 if (await isApiUp()) {
                   const r = await fetch(`${API_BASE}/predict`, {
                     method: "POST",
                     headers: { "Content-Type": "application/json" },
                     body: JSON.stringify(payload),
                   });
                   if (r.ok) return r.json();
                 }
                 // Client-side compute from cached ratings — real per-team
                 // prediction with the full extended market grid. We skip the
                 // 10 pre-baked cached matchups because they were snapshotted
                 // before the extended markets shipped.
                 try {
                   const { predictOffline } = await import("@/lib/predictOffline");
                   const p = predictOffline(payload.league, payload.home, payload.away);
                   if (p) return p;
                 } catch {}
                 // If ratings missing, try the older 10-matchup cache as a fallback.
                 const key = `${payload.league}_${payload.home}_${payload.away}`.replace(/[ '']/g, "_");
                 const cached = PREDICT_MAP[key];
                 if (cached) return { ...cached, is_sample: false };
                 // Absolute last resort — generic sample.
                 return {
                   ...samplePredict,
                   home: payload.home,
                   away: payload.away,
                   league: payload.league,
                   is_sample: true,
                 };
               },

  picks:       (params: { mode?: "backtest" | "upcoming"; n?: number } = {}) => {
                 const q = new URLSearchParams();
                 if (params.mode) q.set("mode", params.mode);
                 if (params.n)    q.set("n", String(params.n));
                 const staticPicks = params.mode === "upcoming"
                   ? (picksUpcoming as Pick[])
                   : (picksBacktest as Pick[]);
                 return apiOrFallback<Pick[]>(`/picks?${q.toString()}`, staticPicks);
               },

  leaderboard: () => apiOrFallback<Leaderboard>("/leaderboard", leaderboard as Leaderboard),

  signup:      async (payload: any) => {
                 if (await isApiUp()) {
                   const r = await fetch(`${API_BASE}/signup`, {
                     method: "POST",
                     headers: { "Content-Type": "application/json" },
                     body: JSON.stringify(payload),
                   });
                   if (r.ok) return r.json();
                 }
                 // Prototype: persist to AsyncStorage.
                 const bucket = "bankerai_prototype_signups";
                 const raw = (await AsyncStorage.getItem(bucket)) || "[]";
                 const list = JSON.parse(raw);
                 const code = "PROTO-" + Math.random().toString(36).slice(2, 6).toUpperCase();
                 list.push({ ...payload, referral_code: code, ts: new Date().toISOString() });
                 await AsyncStorage.setItem(bucket, JSON.stringify(list));
                 return { referral_code: code, is_new: true, tier: payload.invite_code ? "gold" : "waitlist" };
               },
};
