/**
 * Team logo helper. ESPN CDN hosts club crests keyed by their internal team ID.
 * We keep a lookup for the clubs that appear in our predictions. Any club not
 * in the map falls back to a coloured initial in `TeamLogo`.
 */

const ESPN_BASE = "https://a.espncdn.com/i/teamlogos/soccer/500";

// Map: our internal team name → ESPN team ID.
const ESPN_ID: Record<string, string> = {
  // Premier League
  "Arsenal":          "359",
  "Aston Villa":      "362",
  "Bournemouth":      "349",
  "Brentford":        "337",
  "Brighton":         "331",
  "Burnley":          "379",
  "Chelsea":          "363",
  "Crystal Palace":   "384",
  "Everton":          "368",
  "Fulham":           "370",
  "Ipswich":          "373",
  "Leeds":            "357",
  "Leicester":        "375",
  "Liverpool":        "364",
  "Luton":            "301",
  "Man City":         "382",
  "Man United":       "360",
  "Newcastle":        "361",
  "Nott'm Forest":    "393",
  "Sheffield United": "398",
  "Southampton":      "376",
  "Sunderland":       "366",
  "Tottenham":        "367",
  "West Ham":         "371",
  "Wolves":           "380",
  // La Liga
  "Barcelona":        "83",
  "Real Madrid":      "86",
  "Atletico Madrid":  "1068",
  "Ath Bilbao":       "93",
  "Real Sociedad":    "89",
  "Sevilla":          "243",
  "Valencia":         "94",
  "Villarreal":       "102",
  "Betis":            "244",
  "Getafe":           "2922",
  "Girona":           "9812",
  "Osasuna":          "97",
  // Bundesliga
  "Bayern Munich":    "132",
  "Dortmund":         "124",
  "Leipzig":          "11420",
  "Leverkusen":       "131",
  "Frankfurt":        "125",
  "Wolfsburg":        "138",
  "Stuttgart":        "134",
  "M'gladbach":       "133",
  "Union Berlin":     "12734",
  "Augsburg":         "8298",
  // Serie A
  "Inter":            "110",
  "Juventus":         "111",
  "Milan":            "103",
  "Roma":             "104",
  "Lazio":            "105",
  "Napoli":           "114",
  "Atalanta":         "108",
  "Fiorentina":       "109",
  "Torino":           "112",
  "Bologna":          "107",
  // Ligue 1
  "Paris SG":         "160",
  "Marseille":        "176",
  "Lyon":             "165",
  "Monaco":           "174",
  "Lille":            "166",
  "Rennes":           "172",
  "Nice":             "162",
  "Lens":             "3243",
};

/**
 * DISABLED — returns null for every team, so `TeamLogo` renders its initials
 * tile instead.
 *
 * This used to hotlink `a.espncdn.com/i/teamlogos/...`. Two problems, either
 * one sufficient on its own:
 *
 *  1. No licence. ESPN's terms prohibit reproducing content from their
 *     services commercially, and this was an undocumented internal CDN path,
 *     not an agreed feed.
 *  2. Club crests are registered trademarks regardless of who hosts the image.
 *
 * BankerAI charges ₦1,500–₦10,000/month, which makes this commercial use of
 * third-party marks with no agreement — a materially different position from
 * editorial use. The initials fallback already existed and costs nothing.
 *
 * The ID map above is kept, unused, so this is a one-line revert if a licensed
 * crest feed is ever obtained.
 */
export function logoUrl(_teamName: string): string | null {
  return null;
}

// Deterministic accent colour based on team name (used for fallback tiles).
const PALETTE = [
  "#3B82F6", "#EF4444", "#10B981", "#F59E0B", "#8B5CF6",
  "#EC4899", "#14B8A6", "#F97316", "#6366F1", "#84CC16",
];
export function teamAccent(teamName: string): string {
  let h = 0;
  for (let i = 0; i < teamName.length; i++) h = (h * 31 + teamName.charCodeAt(i)) >>> 0;
  return PALETTE[h % PALETTE.length];
}

export function teamInitials(teamName: string): string {
  const parts = teamName.split(/\s+/);
  if (parts.length === 1) return teamName.slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}
