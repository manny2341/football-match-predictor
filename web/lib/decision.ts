import type { Pick, Prediction } from "@/lib/api";
import { fixtureIdentity, selectionIdentity } from "@/lib/pickIdentity";

/** One outcome of the market, with the model's figures for it. */
export interface DecisionOutcome {
  label: string;
  selection: string;
  probability: number;
  fairOdds: number;
  bookmakerOdds?: number;
}

/** A portable, non-sensitive selection shared by BankerAI's five products. */
export interface DecisionContext {
  fixture_id?: string;
  selection_id?: string;
  league: string;
  leagueName?: string;
  date?: string;
  home: string;
  away: string;
  market?: string;
  selection?: string;
  pickLabel?: string;
  probability?: number;
  fairOdds?: number;
  bookmakerOdds?: number;
  /** Present when an international prediction's two leading 1X2 outcomes
   *  are within the close-call threshold. */
  closeCallLeadPoints?: number;
  /** Every outcome of the market, so a price can be checked for each side
   *  and not only the favourite. Stays on the page: never put in a URL. */
  outcomes?: DecisionOutcome[];
  source: "picks" | "predictor" | "accumulator" | "tracker";
}

export function fixtureKey(value: Pick | DecisionContext): string {
  return fixtureIdentity(value);
}

export function decisionFromPick(pick: Pick, source: DecisionContext["source"] = "picks"): DecisionContext {
  return {
    fixture_id: pick.fixture_id,
    selection_id: pick.selection_id,
    league: pick.league,
    leagueName: pick.league_name,
    date: pick.date || undefined,
    home: pick.home,
    away: pick.away,
    market: pick.market,
    selection: pick.selection || (pick.pick_team ? `${pick.pick_team} to win` : undefined),
    pickLabel: pick.pick_label,
    probability: pick.pick_prob,
    fairOdds: pick.fair_odds,
    bookmakerOdds: pick.book_odds || undefined,
    source,
  };
}

export function decisionFromPrediction(
  prediction: Prediction,
  date?: string,
  leagueName?: string,
): DecisionContext {
  const outcomes = [
    { label: "H", selection: `${prediction.home} to win`, probability: prediction.p_home, fairOdds: prediction.odds_home },
    { label: "D", selection: "Draw", probability: prediction.p_draw, fairOdds: prediction.odds_draw },
    { label: "A", selection: `${prediction.away} to win`, probability: prediction.p_away, fairOdds: prediction.odds_away },
  ];
  const top = outcomes.reduce((best, row) => row.probability > best.probability ? row : best);
  const ranked = [...outcomes].sort((a, b) => b.probability - a.probability);
  const leadPoints = (ranked[0].probability - ranked[1].probability) * 100;
  return {
    league: prediction.league,
    leagueName,
    date,
    home: prediction.home,
    away: prediction.away,
    market: "1X2",
    selection: top.selection,
    pickLabel: top.label,
    probability: top.probability,
    fairOdds: top.fairOdds,
    closeCallLeadPoints: prediction.model_kind === "international_elo" && leadPoints <= 2
      ? leadPoints
      : undefined,
    outcomes,
    source: "predictor",
  };
}

export function decisionSearch(value: DecisionContext): string {
  const params = new URLSearchParams({
    ctx: "1",
    league: value.league,
    home: value.home,
    away: value.away,
    source: value.source,
  });
  const optional: [string, string | number | undefined][] = [
    ["fixtureId", value.fixture_id], ["selectionId", value.selection_id],
    ["leagueName", value.leagueName], ["date", value.date], ["market", value.market],
    ["selection", value.selection], ["pickLabel", value.pickLabel],
    ["probability", value.probability], ["fairOdds", value.fairOdds],
    ["bookmakerOdds", value.bookmakerOdds],
    ["closeCallLeadPoints", value.closeCallLeadPoints],
  ];
  optional.forEach(([key, item]) => {
    if (item !== undefined && item !== "") params.set(key, String(item));
  });
  return params.toString();
}

export function decisionHref(path: string, value: DecisionContext): string {
  return `${path}?${decisionSearch(value)}`;
}

export function decisionFromSearch(search: URLSearchParams): DecisionContext | null {
  if (search.get("ctx") !== "1") return null;
  const text = (key: string, maximum: number): string | undefined => {
    const raw = search.get(key);
    if (!raw) return undefined;
    const cleaned = raw.replace(/[\r\n\u0000-\u001f\u007f]/g, " ").trim();
    return cleaned ? cleaned.slice(0, maximum) : undefined;
  };
  const league = text("league", 32);
  const home = text("home", 120);
  const away = text("away", 120);
  if (!league || !home || !away) return null;
  const number = (key: string, minimum: number, maximum: number): number | undefined => {
    const raw = search.get(key);
    if (raw == null || raw === "") return undefined;
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed >= minimum && parsed <= maximum ? parsed : undefined;
  };
  const source = search.get("source");
  const rawDate = text("date", 40);
  return {
    fixture_id: text("fixtureId", 64),
    selection_id: text("selectionId", 64),
    league,
    leagueName: text("leagueName", 120),
    date: rawDate && /^\d{4}-\d{2}-\d{2}(?:T.*)?$/.test(rawDate) ? rawDate : undefined,
    home,
    away,
    market: text("market", 100),
    selection: text("selection", 160),
    pickLabel: text("pickLabel", 80),
    probability: number("probability", 0, 1),
    fairOdds: number("fairOdds", 1, 10_000),
    bookmakerOdds: number("bookmakerOdds", 1.01, 10_000),
    closeCallLeadPoints: number("closeCallLeadPoints", 0, 2),
    source: source === "predictor" || source === "accumulator" || source === "tracker" ? source : "picks",
  };
}

export function pickFromDecision(value: DecisionContext): Pick | null {
  if (value.probability == null || value.fairOdds == null || !value.pickLabel) return null;
  const fixture_id = fixtureIdentity(value);
  return {
    fixture_id,
    selection_id: selectionIdentity({
      ...value,
      fixture_id,
      pick_label: value.pickLabel,
    }),
    league: value.league,
    league_name: value.leagueName || value.league,
    flag: "",
    date: value.date || null,
    home: value.home,
    away: value.away,
    pick_team: value.selection || value.pickLabel,
    pick_label: value.pickLabel,
    market: value.market,
    selection: value.selection,
    pick_prob: value.probability,
    fair_odds: value.fairOdds,
    book_odds: value.bookmakerOdds || null,
    edge: 0,
    confidence: value.probability,
    expected_score: { home: 0, away: 0 },
    actual_score: null,
    correct: null,
    reasons: [],
  };
}
