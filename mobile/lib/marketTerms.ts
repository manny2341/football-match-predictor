export function bookmakerMarketLabel(market?: string | null): string {
  const raw = (market || "").trim();
  if (!raw) return "";
  const normal = raw.toLowerCase();
  if (normal === "1x2" || normal === "match result") return "Full-time result (1X2)";
  if (normal === "double chance") return "Double chance (1X / 12 / X2)";
  if (normal === "btts" || normal.includes("both teams to score")) return "Both teams to score (BTTS / GG–NG)";
  if (normal === "draw no bet" || normal === "dnb") return "Draw no bet (DNB / 2Way)";
  if (normal.includes("asian handicap")) return "Asian handicap";
  if (normal === "handicap") return "3-way handicap";
  if (normal === "correct score") return "Correct score";
  const line = raw.match(/(?:over\s*\/\s*under|total goals?)\s*(\d+(?:\.\d+)?)/i)?.[1];
  if (line) return `Total goals — Over/Under ${line}`;
  if (normal.includes("over/under") || normal.includes("over / under") || normal === "total goals") return "Total goals (Over/Under)";
  if (normal.includes("booking") || normal.includes("cards")) {
    const cardLine = raw.match(/(\d+(?:\.\d+)?)/)?.[1];
    return cardLine ? `Total bookings (cards) — Over/Under ${cardLine}` : "Total bookings (cards)";
  }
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

export function displayPickTerms(pick: {
  pick_label?: string; home: string; away: string; market?: string; selection?: string; pick_team?: string;
}): { selection: string; market: string } {
  const decoded = describePick(pick.pick_label || "", pick.home, pick.away);
  return {
    market: decoded.market || bookmakerMarketLabel(pick.market),
    selection: decoded.market
      ? decoded.selection
      : pick.selection || (pick.pick_team ? `${pick.pick_team} to win` : "Selection"),
  };
}
