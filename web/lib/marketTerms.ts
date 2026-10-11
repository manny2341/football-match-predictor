/**
 * Translate BankerAI's internal market-family names into the terminology a
 * customer can look up on Bet9ja, BetKing, SportyBet or 1xBet. Unknown names
 * stay unchanged: showing the provider's exact value is safer than guessing.
 */
export function bookmakerMarketLabel(market?: string | null): string {
  const raw = (market || "").trim();
  if (!raw) return "";
  const normal = raw.toLowerCase();

  if (normal === "1x2" || normal === "match result") return "Full-time result (1X2)";
  if (normal === "double chance") return "Double chance (1X / 12 / X2)";
  if (normal === "btts" || normal.includes("both teams to score")) {
    return "Both teams to score (BTTS / GG–NG)";
  }
  if (normal === "draw no bet" || normal === "dnb") return "Draw no bet (DNB / 2Way)";
  if (normal.includes("asian handicap")) return "Asian handicap";
  if (normal === "handicap") return "3-way handicap";
  if (normal === "correct score") return "Correct score";
  if (normal.includes("half-time") && normal.includes("result")) return "Half-time result (HT 1X2)";

  const totalLine = raw.match(/(?:over\s*\/\s*under|total goals?)\s*(\d+(?:\.\d+)?)/i)?.[1];
  if (totalLine) return `Total goals — Over/Under ${totalLine}`;
  if (normal.includes("over/under") || normal.includes("over / under") || normal === "total goals") {
    return "Total goals (Over/Under)";
  }

  if (normal.includes("booking") || normal.includes("cards")) {
    const cardLine = raw.match(/(\d+(?:\.\d+)?)/)?.[1];
    return cardLine
      ? `Total bookings (cards) — Over/Under ${cardLine}`
      : "Total bookings (cards)";
  }

  return raw;
}

/** Upgrade legacy human labels stored in already-issued share tokens. */
export function bookmakerSelectionLabel(selection?: string | null, market?: string | null): string {
  const raw = (selection || "").trim();
  if (!raw) return "";
  const value = raw.toLowerCase();
  const family = (market || "").toLowerCase();
  if (family.includes("double chance") && value === "either team") {
    return "No draw — either team wins (12)";
  }
  if ((family === "btts" || family.includes("both teams to score")) && value === "yes") return "Yes (GG)";
  if ((family === "btts" || family.includes("both teams to score")) && value === "no") return "No (NG)";
  if ((family === "1x2" || family.includes("match result") || family.includes("full-time result")) && value === "draw") {
    return "Draw (X)";
  }
  return raw;
}
