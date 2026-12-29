/**
 * API client with static-JSON fallback for offline / prototype mode.
 *
 * Strategy:
 *   1. Try the live FastAPI (from expo config `extra.apiUrl`).
 *   2. On failure, fall back to bundled JSON under mobile/data/.
 *   3. Never fabricate successful writes when the API is offline.
 *
 * This lets testers explore the whole app via Expo Go even before the
 * backend is deployed.
 */
import type { LeagueRecord } from "../../shared/leagueRecord";
import type { DomesticTables, LeagueRow } from "../../shared/leagueTable";
import Constants from "expo-constants";
import { authHeader } from "@/lib/supabase";
import { requestPrediction } from "@/lib/predictRequest";
import {
  AuthoritativeApiError,
  fetchAccountablePicks,
  fetchPicksFeed,
  fetchAccumulatorPool,
  fetchPublishedHistory,
  type PublishedHistoryEnvelope,
} from "@/lib/authoritativeRequest";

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
// app.json used to carry "http://localhost:8080", which on a phone resolves to
// the phone itself — so any build talked to nothing and every screen silently
// fell back to bundled sample data behind the prototype banner. The committed
// default is now production; EXPO_PUBLIC_API_URL overrides it for local work,
// so pointing at a laptop no longer requires editing committed config.
export const API_BASE =
  process.env.EXPO_PUBLIC_API_URL || extra.apiUrl || "https://bankerai-production.up.railway.app";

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
let apiUpCacheAt = 0;
// Retry a negative result soon: a Railway container that was merely cold is
// warm within seconds, and pinning the session to sample data over one slow
// request is worse than briefly showing an empty state.
const API_DOWN_TTL_MS = 20_000;

async function ping(ms: number): Promise<boolean> {
  try {
    const ctrl = new AbortController();
    const timeout = setTimeout(() => ctrl.abort(), ms);
    const r = await fetch(`${API_BASE}/`, { signal: ctrl.signal });
    clearTimeout(timeout);
    return r.ok;
  } catch {
    return false;
  }
}

async function isApiUp(): Promise<boolean> {
  // 2.5s against a backend that cold-starts in 10-15s, with `false` cached
  // for the life of the process: one slow first launch pinned the whole app
  // to bundled sample data behind the prototype banner, permanently, with no
  // way back short of a restart. Same defect the web client had at 12s.
  //
  // A confirmed `true` sticks — the API rarely drops mid-session. A `false`
  // expires, because "cold" and "down" look identical at the first request
  // and only one of them stays true.
  const now = Date.now();
  if (apiUpCache === true) return true;
  if (apiUpCache === false && now - apiUpCacheAt < API_DOWN_TTL_MS) return false;

  let ok = await ping(15_000);
  if (!ok) ok = await ping(8_000);
  apiUpCache = ok;
  apiUpCacheAt = now;
  return ok;
}

export async function isPrototypeMode(): Promise<boolean> {
  return !(await isApiUp());
}

/** Endpoints currently answering with bundled sample data instead of the API. */
const servedFromSample = new Set<string>();

/** True once any request has quietly fallen back to bundled data. */
export function isShowingSampleData(): boolean {
  return servedFromSample.size > 0;
}

async function apiOrFallback<T>(path: string, fallback: T, init?: RequestInit): Promise<T> {
  // The fallback itself is fine — an app that shows nothing offline is worse
  // than one showing samples. What was wrong is that it was SILENT at the
  // per-call level: the prototype banner is driven by isApiUp(), so a reachable
  // API that 500s or throws on one endpoint returned bundled sample data while
  // the app still presented itself as live. Record every fallback so the banner
  // reflects the data on screen rather than the result of one ping.
  if (await isApiUp()) {
    try {
      // The token is what the API reads a tier from; without it a paid
      // member is served the free slate.
      const r = await fetch(`${API_BASE}${path}`, {
        ...init,
        headers: { "Content-Type": "application/json", ...(await authHeader()), ...(init?.headers || {}) },
      });
      if (r.ok) {
        servedFromSample.delete(path);
        return r.json();
      }
    } catch { /* fall through to the sample */ }
  }
  servedFromSample.add(path);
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
  /** Cups and national teams: priced from team ratings, no league table. */
  elo_only?: boolean;
}
export interface Pick {
  fixture_id: string;
  selection_id?: string;
  league: string; league_name: string; flag: string; date: string | null;
  home: string; away: string;
  pick_team: string; pick_label: string;
  market?: string;
  selection?: string;
  pick_prob: number; fair_odds: number; book_odds: number | null;
  /** How often picks at this chance have landed (settled picks). Accumulators
   *  multiply this; pick_prob stays the published figure. */
  calibrated_prob?: number | null;
  edge: number; confidence: number;
  expected_score: { home: number; away: number };
  actual_score: { home: number; away: number } | null;
  correct: boolean | null;
  reasons: string[];
}
export interface Leaderboard {
  total: number; correct: number; rate: number;
  per_league: LeagueRecord[];
  per_bucket: { label: string; n: number; correct: number; rate: number }[];
}
export type PublishedPickHistory = PublishedHistoryEnvelope<Pick>;

// ---- Public API ------------------------------------------------------------
export interface OpenMatch {
  league: string;
  league_name: string;
  flag: string;
  home: string;
  away: string;
  home_display: string;
  away_display: string;
  date: string | null;
}

export interface LeagueTable {
  league: string;
  name: string;
  season: string;
  /** Date of the newest result counted, YYYY-MM-DD. */
  updated: string;
  table: LeagueRow[];
}

/** For facts with no honest offline copy: throws when the server has none. */
async function serverOnly<T>(path: string): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15_000);
  try {
    const r = await fetch(`${API_BASE}${path}`, { signal: ctrl.signal });
    if (!r.ok) throw new Error(`Not available (${r.status}).`);
    return await r.json() as T;
  } finally { clearTimeout(timer); }
}

export const api = {
  leagues:     () => apiOrFallback<League[]>("/leagues", leagues as League[]),

  teams:       (league: string) => apiOrFallback<string[]>(
                 `/teams?league=${league}`, TEAMS_MAP[league] || [],
               ),

  predict:     async (payload: { league: string; home: string; away: string }) => {
                 // Tag the source. The offline path below is a real
                 // computation, not a placeholder — but it uses cached ratings
                 // and skips everything the server knows that the bundle
                 // doesn't, and it was returned indistinguishable from a server
                 // prediction.
                 if (await isApiUp()) {
                   // Signed in, the API answers with the member's own
                   // allowance and, on a paid plan, the full market list. A
                   // refusal throws: only an unreachable server may reach the
                   // on-device estimate below.
                   const r = await requestPrediction(API_BASE, payload, await authHeader());
                   return { ...r, _source: "api" as const };
                 }
                 // Client-side compute from cached ratings — real per-team
                 // prediction with the full extended market grid. We skip the
                 // 10 pre-baked cached matchups because they were snapshotted
                 // before the extended markets shipped.
                 try {
                   const { predictOffline } = await import("@/lib/predictOffline");
                   const p = predictOffline(payload.league, payload.home, payload.away);
                   if (p) return { ...p, _source: "offline" as const };
                 } catch {}
                 // If ratings missing, try the older 10-matchup cache as a fallback.
                 const key = `${payload.league}_${payload.home}_${payload.away}`.replace(/[ '']/g, "_");
                 const cached = PREDICT_MAP[key];
                 if (cached) return { ...cached, is_sample: false, _source: "cached" as const };
                 // Absolute last resort — generic sample.
                 return {
                   ...samplePredict,
                   home: payload.home,
                   away: payload.away,
                   league: payload.league,
                   is_sample: true,
                 };
               },

  /** Today's open match: one fixture whose every market a free reader can
   *  see. Null when there is none or the API cannot be reached; the locked
   *  preview then stands on its own. */
  openMatch:   async (): Promise<OpenMatch | null> => {
                 try {
                   const r = await fetch(`${API_BASE}/predict/open-match`);
                   if (!r.ok) return null;
                   const body = await r.json() as { match: OpenMatch | null };
                   return body.match ?? null;
                 } catch {
                   return null;
                 }
               },

  /** Throws when it cannot be read. There is no bundled table to fall back
   *  to: an old league position shown as today's would be wrong, not stale. */
  standings:   async (league: string): Promise<LeagueTable> => {
                 return serverOnly<LeagueTable>(`/standings/${encodeURIComponent(league)}`);
               },
  /** Each side of a European tie in its own league's table. */
  domesticTables: (home: string, away: string) => serverOnly<DomesticTables>(
                 `/teams/domestic-tables?home=${encodeURIComponent(home)}&away=${encodeURIComponent(away)}`),

  picksPool:   async () => {
                 if (!(await isApiUp())) {
                   throw new AuthoritativeApiError("/picks/pool", null);
                 }
                 return fetchAccumulatorPool<Pick>(
                   API_BASE,
                   { headers: { "Content-Type": "application/json", ...(await authHeader()) } },
                 );
               },

  picks:       async (params: { n?: number } = {}) => {
                 if (!(await isApiUp())) {
                   throw new AuthoritativeApiError("/picks", null);
                 }
                 return fetchAccountablePicks<Pick>(
                   API_BASE,
                   params,
                   { headers: { "Content-Type": "application/json", ...(await authHeader()) } },
                 );
               },

  picksFeed:   async (params: { n?: number } = {}) => {
                 if (!(await isApiUp())) {
                   throw new AuthoritativeApiError("/picks", null);
                 }
                 return fetchPicksFeed<Pick>(
                   API_BASE,
                   params,
                   { headers: { "Content-Type": "application/json", ...(await authHeader()) } },
                 );
               },

  picksHistory: async (params: { n?: number; gradedOnly?: boolean } = {}) => {
                  if (!(await isApiUp())) {
                    throw new AuthoritativeApiError("/picks/history", null);
                  }
                  return fetchPublishedHistory<Pick>(
                    API_BASE,
                    params,
                    { headers: { "Content-Type": "application/json", ...(await authHeader()) } },
                  );
                },

  /** Our record is only ever the live one. This used to fall back to a bundled
   *  24-pick sample, shown as if it were the current record. */
  leaderboard: () => serverOnly<Leaderboard>("/leaderboard"),
  leagueRecord: (league: string) => serverOnly<LeagueRecord>(`/leaderboard/${encodeURIComponent(league)}`),

  /** Delete the signed-in account. Identity comes from the token only; the
   *  server cancels any recurring charge first (DELETE /account). Google Play
   *  requires this inside the app for any app that creates accounts. */
  deleteAccount: async (): Promise<{ deleted: boolean }> => {
                 const r = await fetch(`${API_BASE}/account`, {
                   method: "DELETE",
                   headers: { ...(await authHeader()) },
                 });
                 if (!r.ok) {
                   const b = await r.json().catch(() => ({} as { detail?: { message?: string; error?: string } | string }));
                   const d = b.detail;
                   const msg = typeof d === "string" ? d : d?.message || d?.error;
                   throw new Error(msg || `Could not delete the account (${r.status}).`);
                 }
                 return r.json();
               },
};
