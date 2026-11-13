// Single source of truth for navigation destinations + labels.
//
// The desktop top-nav (Nav.tsx) and the mobile bottom bar (MobileTabBar.tsx)
// used to keep their own separate link arrays, which had drifted. Both navs
// now consume this file, so labels and routes stay in lockstep.
//
// Canonical labels are emoji-free; consumers decorate with icons + badges.

export type NavBadge = "NEW" | "LIVE" | "POPULAR" | "BETA";

export interface NavRoute {
  href: string;
  label: string;    // canonical, used by desktop
  short?: string;   // compact label for the mobile bottom bar
  desc?: string;    // one-liner for the mobile "More" sheet
  badge?: NavBadge;
  /** Static file or off-site destination — rendered as a plain <a> in a new
   *  tab rather than a next/link, which can't client-route to a non-route. */
  external?: boolean;
}

export const ROUTES = {
  home:        { href: "/",             label: "Home" },
  // Every match today, tomorrow and this weekend with the model's chances.
  predictions: { href: "/predictions/today", label: "Football predictions", short: "Predictions",
                 desc: "Every match today, tomorrow and this weekend, with the model's chances." },
  // "Today's Picks" = the AI's ranked picks for upcoming fixtures. Renamed from
  // "My Picks" so it's no longer confused with "Bet Tracker" (the user's own
  // logged bets), which was previously "My Bets".
  picks:       { href: "/picks",        label: "Today's Picks", short: "Picks" },
  predict:     { href: "/predict",      label: "Predict",
                 desc: "Choose a scheduled match and compare every result chance.",
                 badge: "POPULAR" as NavBadge },
  accumulator: { href: "/accumulator",  label: "Accumulator",   short: "Acca" },
  pricing:     { href: "/pricing",      label: "Plans & pricing", short: "Plans",
                 desc: "What each plan includes, and what it costs." },
  coach:       { href: "/coach",        label: "Coach",
                 desc: "Chat about form and head-to-head data. Paid plans." },
  tracker:     { href: "/tracker",      label: "Bet Tracker",   short: "Tracker",
                 desc: "Track your bets, ROI and betting history." },
  slipScan:    { href: "/slip-scan",    label: "Scan a slip",
                 desc: "Extract and review a supported football bet-slip screenshot.",
                 badge: "BETA" as NavBadge },
  injuries:    { href: "/injuries",     label: "Injuries",
                 desc: "View injury and suspension updates before kickoff." },
  trackRecord: { href: "/track-record", label: "Track Record",
                 desc: "Monitor prediction accuracy, profit and performance over time.",
                 badge: "LIVE" as NavBadge },
  leaderboard: { href: "/leaderboard",  label: "Leaderboard",
                 desc: "See which leagues have the strongest recent published record." },
  standings:   { href: "/standings",    label: "League tables",
                 desc: "Compare current positions, points, goal difference and recent form." },
  about:       { href: "/about",        label: "About",
                 desc: "Learn how BankerAI creates, records and grades predictions responsibly." },
  settings:    { href: "/settings",     label: "Preferences",
                 desc: "Risk profile, favourite teams and league selection." },
  // Content, not settings. /notifications explains current channel
  // availability; this is the record of what changed.
  updates:     { href: "/updates",      label: "What's new", short: "Updates",
                 desc: "New competitions, model changes and fixes — newest first.",
                 badge: "NEW" as NavBadge },
  notifications: { href: "/notifications", label: "Notifications",
                   desc: "Choose optional email reminders and see delivery status." },
  help:        { href: "/help",         label: "Help Centre",
                 desc: "FAQs, tutorials and customer support." },
  // The 16-page explainer deck. New users otherwise only meet it in the Help
  // Centre or the footer — i.e. after they're already lost — so it earns a
  // permanent slot in both navs.
  handbook:    { href: "/handbook", label: "Handbook",
                 desc: "How to read probabilities and fair odds, plus their limits." },
} satisfies Record<string, NavRoute>;

// Desktop: the logo links Home, so primary tabs skip it. Four, not five: with
// five links plus search, theme, log in and the CTA, every two-word label
// ("Today's Picks", "Bet Tracker", "Log in") broke onto two lines at every
// width up to 1920px and the bar grew to 83px (MotionSites rubric audit,
// 6 Nov 2026). Track Record is promoted: it is the product's proof, and it
// sat sixth in More. Coach and Bet Tracker lead the More menu instead.
export const DESKTOP_PRIMARY: NavRoute[] = [
  ROUTES.picks, ROUTES.predict, ROUTES.accumulator, ROUTES.trackRecord,
];
export const DESKTOP_MORE: NavRoute[] = [
  ROUTES.predictions, ROUTES.coach, ROUTES.tracker, ROUTES.slipScan,
  ROUTES.updates,
  ROUTES.pricing,
  ROUTES.injuries, ROUTES.leaderboard, ROUTES.standings,
  ROUTES.about, ROUTES.handbook, ROUTES.settings,
];

// Mobile: Home leads the bottom bar (thumb-reach landing); the 5th slot opens
// the "More" sheet.
// Predict comes before Picks: it is the free tier's main interactive offering
// and the first thing a new visitor should reach, so it takes the first slot
// after Home rather than the centre one.
//
// Coach used to hold a primary slot despite a free-tier quota of 0 (see
// LLM_QUOTAS in api/main.py) — the bar was promoting a feature most visitors
// cannot use and burying the one they can. It now lives in the More sheet,
// where its paying users still find it.
export const MOBILE_PRIMARY: NavRoute[] = [
  ROUTES.home, ROUTES.predict, ROUTES.picks, ROUTES.accumulator,
];

// Grouped into sections so a long menu doesn't feel like a wall of tiles.
// Tools = things the user does. Insights = data the user reads. Account =
// settings + support + meta.
export const MOBILE_MORE_SECTIONS: { title: string; items: NavRoute[] }[] = [
  { title: "Tools",    items: [ROUTES.coach, ROUTES.tracker, ROUTES.slipScan, ROUTES.injuries] },
  { title: "Insights", items: [ROUTES.predictions, ROUTES.trackRecord, ROUTES.leaderboard, ROUTES.standings] },
  { title: "Account",  items: [ROUTES.updates, ROUTES.pricing, ROUTES.notifications, ROUTES.settings, ROUTES.help, ROUTES.handbook, ROUTES.about] },
];

// Flat list preserved for anywhere that still consumes it.
export const MOBILE_MORE: NavRoute[] = MOBILE_MORE_SECTIONS.flatMap((s) => s.items);

// Icon per destination in the mobile "More" sheet, keyed by href.
//
// These were emoji. Emoji-as-interface-icon renders differently on every
// platform (Apple, Google and Windows all draw the brain and gear glyphs
// differently), can't
// inherit currentColor, and reads as a generated-UI tell. Lucide gives one
// consistent stroke weight that follows the theme.
//
// League FLAGS elsewhere in the product stay as emoji deliberately: they come
// from the API as data, and with club/competition logos blocked on licensing
// grounds they're the only visual league identifier we have.
import { Bell, Bot, BookOpen, CalendarDays, ClipboardList, CreditCard, Info, Megaphone, MessageCircle, ScanLine, Settings, Stethoscope, TableProperties, TrendingUp, Trophy, type LucideIcon } from "lucide-react";

export const MOBILE_MORE_ICON: Record<string, LucideIcon> = {
  "/predictions/today": CalendarDays,
  "/updates":       Megaphone,
  "/pricing":       CreditCard,
  "/coach":         Bot,
  "/tracker":       ClipboardList,
  "/slip-scan":     ScanLine,
  "/injuries":      Stethoscope,
  "/track-record":  TrendingUp,
  "/leaderboard":   Trophy,
  "/standings":     TableProperties,
  "/notifications": Bell,
  "/settings":      Settings,
  "/help":          MessageCircle,
  "/handbook":      BookOpen,
  "/about":         Info,
};

// Tile hue per menu item — matches the icon's semantic category so the sheet
// scans visually before you read a label.
export const MOBILE_MORE_TILE_HUE: Record<string, "violet" | "cyan" | "gold" | "green"> = {
  "/updates":       "green",
  "/pricing":       "gold",
  "/coach":         "violet",
  "/tracker":       "violet",
  "/slip-scan":     "green",
  "/injuries":      "violet",
  "/track-record":  "cyan",
  "/leaderboard":   "cyan",
  "/standings":     "cyan",
  "/notifications": "gold",
  "/settings":      "gold",
  "/help":          "gold",
  "/handbook": "gold",
  "/about":         "gold",
};
