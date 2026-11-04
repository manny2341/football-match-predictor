"use client";

import { track } from "@vercel/analytics";
import type { League } from "@/lib/api";
import { ScrollChips } from "@/components/ui";

/**
 * Horizontal league selector on /predict.
 *
 * The dropdown still exists and still works — it is the accessible control and
 * the only sane way to reach the fortieth league. But a <select> hides the
 * catalogue behind a tap, so a visitor could not see that BankerAI covers the
 * Premier League, La Liga and Serie A without opening it. Coverage that has to
 * be discovered is coverage that is not communicated.
 *
 * Leagues with no published schedule sort last and render quieter, rather than
 * being hidden: "Bundesliga — no fixtures" is honest and says we cover it.
 * Dropping it silently would read as not covering it at all.
 *
 * The rail itself is now ScrollChips from the control system rather than
 * markup local to this file, so it matches the track-record filters: same
 * radius, same 44px target, same selected fill, same focus ring. It also
 * inherits the two things this file used to lack — an edge fade so the reader
 * can see there is more to scroll, and arrow-key movement so forty leagues are
 * one tab stop instead of forty.
 */
export function LeagueChips({
  leagues,
  value,
  onChange,
}: {
  leagues: League[];
  value: string;
  onChange: (code: string) => void;
}) {
  if (leagues.length === 0) return null;

  return (
    // No visible heading: the picker's "Competition" row, with the dropdown
    // that reaches every other league, sits directly above this rail.
    <ScrollChips
      className="mb-3"
      ariaLabel="Choose a league"
      value={value}
      onChange={(code) => {
        onChange(code);
        track("league_selected", { league: code, from: "chips" });
      }}
      options={leagues.map((l) => ({
        value: l.code,
        label: l.name,
        note: l.has_fixtures === false ? "no fixtures" : undefined,
        deprioritised: l.has_fixtures === false,
      }))}
    />
  );
}
