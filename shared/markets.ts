/** Framework-neutral football-market vocabulary shared by web and mobile. */
export type MarketPreference =
  | "1x2" | "double_chance" | "btts" | "over_under"
  | "handicap" | "correct_score" | "accumulators";

export const MARKET_LABELS: Record<MarketPreference, string> = {
  "1x2": "Full-time result (1X2)",
  "double_chance": "Double chance (1X / X2 / 12)",
  "btts": "Both teams to score (BTTS / GG–NG)",
  "over_under": "Total goals (Over/Under)",
  "handicap": "Handicap",
  "correct_score": "Correct score",
  "accumulators": "Accumulator suggestions",
};

export function marketFamily(market?: string | null): string {
  const raw = (market || "").trim();
  if (!raw) return "1x2";
  const value = raw.toLowerCase();
  if (value.includes("over/under") || value.includes("over / under") || value === "total goals") return "totals";
  if (value === "double chance") return "dc";
  if (value === "1x2" || value === "match result" || value.includes("full-time result")) return "1x2";
  if (value === "btts" || value.includes("both teams to score")) return "btts";
  if (value === "correct score") return "cs";
  if (value === "clean sheet") return "cs2";
  if (value.includes("handicap")) return "handicap";
  if (value.includes("booking") || value.includes("cards")) return "cards";
  return value;
}

export function preferenceMarket(market?: string | null): MarketPreference | null {
  const family = marketFamily(market);
  if (family === "1x2" || family === "cs2") return "1x2";
  if (family === "dc") return "double_chance";
  if (family === "btts") return "btts";
  if (family === "totals") return "over_under";
  if (family === "handicap") return "handicap";
  if (family === "cs") return "correct_score";
  return null;
}

export function bookmakerMarketLabel(market?: string | null): string {
  const raw = (market || "").trim();
  if (!raw) return "";
  const normal = raw.toLowerCase();
  const family = marketFamily(raw);
  if (family === "1x2") return "Full-time result (1X2)";
  if (family === "dc") return "Double chance (1X / 12 / X2)";
  if (family === "btts") return "Both teams to score (BTTS / GG–NG)";
  if (normal === "draw no bet" || normal === "dnb") return "Draw no bet (DNB / 2Way)";
  if (normal.includes("asian handicap")) return "Asian handicap";
  if (normal === "handicap") return "3-way handicap";
  if (family === "cs") return "Correct score";
  if (normal.includes("half-time") && normal.includes("result")) return "Half-time result (HT 1X2)";
  const totalLine = raw.match(/(?:over\s*\/\s*under|total goals?)\s*(\d+(?:\.\d+)?)/i)?.[1];
  if (totalLine) return `Total goals — Over/Under ${totalLine}`;
  if (family === "totals") return "Total goals (Over/Under)";
  if (family === "cards") {
    const cardLine = raw.match(/(\d+(?:\.\d+)?)/)?.[1];
    return cardLine ? `Total bookings (cards) — Over/Under ${cardLine}` : "Total bookings (cards)";
  }
  return raw;
}

export function bookmakerSelectionLabel(selection?: string | null, market?: string | null): string {
  const raw = (selection || "").trim();
  if (!raw) return "";
  const value = raw.toLowerCase();
  const family = marketFamily(market);
  if (family === "dc" && value === "either team") return "No draw — either team wins (12)";
  if (family === "btts" && value === "yes") return "Yes (GG)";
  if (family === "btts" && value === "no") return "No (NG)";
  if (family === "1x2" && value === "draw") return "Draw (X)";
  return raw;
}

export function describePick(label: string, home: string, away: string): { selection: string; market: string } {
  const value = (label || "").toUpperCase().trim();
  if (value === "H") return { selection: `${home} to win (1)`, market: "Full-time result (1X2)" };
  if (value === "D") return { selection: "Draw (X)", market: "Full-time result (1X2)" };
  if (value === "A") return { selection: `${away} to win (2)`, market: "Full-time result (1X2)" };
  if (value === "1X") return { selection: `${home} or Draw (1X)`, market: "Double chance (1X / 12 / X2)" };
  if (value === "12") return { selection: "No draw — either team wins (12)", market: "Double chance (1X / 12 / X2)" };
  if (value === "X2") return { selection: `Draw or ${away} (X2)`, market: "Double chance (1X / 12 / X2)" };
  if (value === "DNB_H" || value === "DNBH") return { selection: `${home} — stake returned on draw`, market: "Draw no bet (DNB / 2Way)" };
  if (value === "DNB_A" || value === "DNBA") return { selection: `${away} — stake returned on draw`, market: "Draw no bet (DNB / 2Way)" };
  if (value === "BTTS_Y" || value === "BTTSY") return { selection: "Yes (GG)", market: "Both teams to score (BTTS / GG–NG)" };
  if (value === "BTTS_N" || value === "BTTSN") return { selection: "No (NG)", market: "Both teams to score (BTTS / GG–NG)" };
  if (value.startsWith("AH_")) {
    const side = value[3];
    const line = value.slice(4);
    const signed = line.startsWith("+") || line.startsWith("-") ? line : `+${line}`;
    return { selection: `${side === "H" ? home : away} (${signed})`, market: "Asian handicap" };
  }
  if (/^[OU]\d/.test(value)) return {
    selection: `${value[0] === "O" ? "Over" : "Under"} ${value.slice(1)} goals`,
    market: "Total goals (Over/Under)",
  };
  if (value.startsWith("CS_")) return { selection: value.slice(3).replace("-", "–"), market: "Correct score" };
  return { selection: label, market: "" };
}
