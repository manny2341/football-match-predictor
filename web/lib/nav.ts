// Single source of truth for navigation destinations + labels.
//
// The desktop top-nav (Nav.tsx) and the mobile bottom bar (MobileTabBar.tsx)
// used to keep their own separate link arrays, which had drifted: desktop
// showed 6 primary tabs incl. Injuries, mobile showed 4 + a sheet, and the same
// concepts were named three different ways ("My Picks" / "Picks" and "My Bets").
// Both navs now consume this file, so labels and routes stay in lockstep.
//
// Canonical labels are emoji-free; the mobile sheet adds its own emoji/desc.

export interface NavRoute {
  href: string;
  label: string;   // canonical, used by desktop
  short?: string;  // compact label for the mobile bottom bar
  desc?: string;   // one-liner for the mobile "More" sheet
}

export const ROUTES = {
  home:        { href: "/",             label: "Home" },
  // "Today's Picks" = the AI's ranked picks for upcoming fixtures. Renamed from
  // "My Picks" so it's no longer confused with "Bet Tracker" (the user's own
  // logged bets), which was previously "My Bets".
  picks:       { href: "/picks",        label: "Today's Picks", short: "Picks" },
  predict:     { href: "/predict",      label: "Predict",
                 desc: "Custom H2H — get a rated tip for any matchup" },
  accumulator: { href: "/accumulator",  label: "Accumulator",   short: "Acca" },
  coach:       { href: "/coach",        label: "Coach" },
  tracker:     { href: "/tracker",      label: "Bet Tracker",   short: "Tracker",
                 desc: "Log real bets, track ROI, Kelly stake" },
  injuries:    { href: "/injuries",     label: "Injuries",
                 desc: "EPL injury + suspension watch" },
  trackRecord: { href: "/track-record", label: "Track record",
                 desc: "Hit rate, ROI, commitment hash" },
  leaderboard: { href: "/leaderboard",  label: "Leaderboard",
                 desc: "Per-league hit rates" },
  about:       { href: "/about",        label: "About",
                 desc: "What BankerAI is (and isn't)" },
  settings:    { href: "/settings",     label: "Preferences",
                 desc: "Risk profile, favourite teams" },
} satisfies Record<string, NavRoute>;

// Desktop: the logo links Home, so primary tabs skip it. Capped at 5 to avoid
// crowding — Injuries moves to the "More" menu (where mobile already had it).
export const DESKTOP_PRIMARY: NavRoute[] = [
  ROUTES.picks, ROUTES.predict, ROUTES.accumulator, ROUTES.coach, ROUTES.tracker,
];
export const DESKTOP_MORE: NavRoute[] = [
  ROUTES.injuries, ROUTES.trackRecord, ROUTES.leaderboard, ROUTES.about, ROUTES.settings,
];

// Mobile: Home leads the bottom bar (thumb-reach landing); the 5th slot opens
// the "More" sheet. Same destinations as desktop, just split for a 4-tab bar.
export const MOBILE_PRIMARY: NavRoute[] = [
  ROUTES.home, ROUTES.picks, ROUTES.coach, ROUTES.accumulator,
];

// Grouped into sections so a 7-item menu doesn't feel like a wall of tiles.
// Tools = things the user does. Insights = things the user reads. Account =
// settings + meta. Sheet renders these with section labels above each group.
export const MOBILE_MORE_SECTIONS: { title: string; items: NavRoute[] }[] = [
  { title: "Tools",    items: [ROUTES.predict, ROUTES.tracker, ROUTES.injuries] },
  { title: "Insights", items: [ROUTES.trackRecord, ROUTES.leaderboard] },
  { title: "Account",  items: [ROUTES.about, ROUTES.settings] },
];

// Flat list preserved for anywhere that still consumes it.
export const MOBILE_MORE: NavRoute[] = MOBILE_MORE_SECTIONS.flatMap((s) => s.items);

// Emoji shown next to each destination in the mobile "More" sheet, keyed by href.
export const MOBILE_MORE_EMOJI: Record<string, string> = {
  "/predict": "🧠", "/tracker": "📊", "/injuries": "🏥",
  "/track-record": "🔍", "/leaderboard": "🏆", "/about": "ℹ️", "/settings": "⚙️",
};
