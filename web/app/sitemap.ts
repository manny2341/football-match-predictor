import type { MetadataRoute } from "next";
import { SITE_URL as BASE } from "@/lib/site";
import { serverAllFixtures, serverNationalTeams } from "@/lib/serverApi";
import { competitionSlug, fixturePageSlug, slugifyTeam } from "@/lib/fixtureSlug";
import { TEAM_PAGE_MIN_RESULTS } from "@/lib/teamPages";

/**
 * Discoverable routes. Kept lean — every URL here should be indexable and
 * user-facing. Utility routes (API endpoints, error pages) are intentionally
 * left out so we don't feed crawlers dead links.
 */
const ROUTES: { path: string; priority: number; changeFreq: MetadataRoute.Sitemap[number]["changeFrequency"] }[] = [
  { path: "/",             priority: 1.0, changeFreq: "daily"  },
  { path: "/picks",        priority: 0.9, changeFreq: "daily"  },
  { path: "/predict",      priority: 0.9, changeFreq: "weekly" },
  { path: "/accumulator",  priority: 0.9, changeFreq: "daily"  },
  { path: "/track-record", priority: 0.8, changeFreq: "weekly" },
  { path: "/leaderboard",  priority: 0.7, changeFreq: "weekly" },
  { path: "/injuries",     priority: 0.6, changeFreq: "daily"  },
  { path: "/pricing",      priority: 0.8, changeFreq: "monthly" },
  { path: "/about",        priority: 0.5, changeFreq: "monthly" },
  { path: "/how-to-choose-a-prediction-site", priority: 0.6, changeFreq: "monthly" },
  // Country pages for readers outside Nigeria (lib/countryPages.ts).
  { path: "/gh",           priority: 0.7, changeFreq: "weekly" },
  { path: "/ke",           priority: 0.7, changeFreq: "weekly" },
  { path: "/ug",           priority: 0.7, changeFreq: "weekly" },
  { path: "/za",           priority: 0.7, changeFreq: "weekly" },
  { path: "/help",         priority: 0.6, changeFreq: "monthly" },
  { path: "/predictions",  priority: 0.9, changeFreq: "daily"  },
  { path: "/banker-of-the-day",    priority: 0.9, changeFreq: "daily" },
  { path: "/predictions/today",    priority: 0.9, changeFreq: "daily" },
  { path: "/predictions/tomorrow", priority: 0.8, changeFreq: "daily" },
  { path: "/predictions/weekend",  priority: 0.8, changeFreq: "daily" },
  { path: "/updates",      priority: 0.6, changeFreq: "weekly" },
  // /settings and /tracker are NOT here. They were, while robots.ts
  // disallowed both — a sitemap is a request to index, so submitting a URL
  // you also forbid earns "Submitted URL blocked by robots.txt" in Search
  // Console and spends crawl budget arguing with itself. They hold personal
  // state and have nothing to rank for, so robots.ts is the one that is right.
  { path: "/legal",           priority: 0.3, changeFreq: "yearly" },
  { path: "/terms",           priority: 0.3, changeFreq: "yearly" },
  { path: "/privacy",         priority: 0.3, changeFreq: "yearly" },
  { path: "/responsible-use", priority: 0.4, changeFreq: "yearly" },
  // Google Play requires this URL to be reachable without the app.
  { path: "/delete-account",  priority: 0.3, changeFreq: "yearly" },
];

/** Revalidated hourly, in step with the fixture pages themselves. */
export const revalidate = 3600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const stat = ROUTES.map((r) => ({
    url: `${BASE}${r.path}`,
    changeFrequency: r.changeFreq,
    priority: r.priority,
  }));

  // Fixture pages render on demand, so the sitemap is the only thing that
  // makes them discoverable — without it they are unreachable pages nobody
  // has linked to. De-duplicated because a pairing can appear more than once
  // in the schedule and the slug is deliberately date-free: one URL per
  // ordered pairing, rather than one duplicate URL per scheduled meeting.
  let fixtures: MetadataRoute.Sitemap = [];
  try {
    const seen = new Set<string>();
    for (const f of await serverAllFixtures()) {
      const slug = fixturePageSlug(f);
      if (!slug || seen.has(slug)) continue;
      seen.add(slug);
      fixtures.push({
        url: `${BASE}/predictions/${slug}`,
        changeFrequency: "daily" as const,
        priority: 0.7,
      });
    }
  } catch {
    // A sitemap missing its fixture block is recoverable on the next
    // revalidation; a sitemap that 500s is not served at all.
  }

  // One hub per competition with upcoming fixtures, for "premier league
  // predictions" style searches. Same source as the fixture block above.
  let hubs: MetadataRoute.Sitemap = [];
  try {
    const names = new Set<string>();
    for (const f of await serverAllFixtures()) if (f.league_name) names.add(f.league_name);
    hubs = [...names].sort().map((name) => ({
      url: `${BASE}/predictions/league/${competitionSlug(name)}`,
      changeFrequency: "daily" as const,
      priority: 0.8,
    }));
  } catch {
    // As above: recoverable on the next revalidation.
  }

  // One page per team with an upcoming fixture, for "arsenal prediction"
  // searches that name no opponent. Searched names, as the pages use.
  // National teams also keep their page between international windows on
  // their recent results, so every one that has played in the results window
  // is listed too ("france prediction" was 404 outside a break until 22 Nov).
  let teams: MetadataRoute.Sitemap = [];
  try {
    const slugs = new Set<string>();
    for (const f of await serverAllFixtures()) {
      for (const name of [f.home_display || f.home, f.away_display || f.away]) {
        const slug = slugifyTeam(name);
        if (slug) slugs.add(slug);
      }
    }
    // A team with only a couple of results and no fixture asks not to be
    // indexed (Eswatini, Malaysia: 2 each on 8 Dec 2026), so it is left out
    // here too; it comes back through the fixtures above once it has one.
    // An older API without `matches` keeps every team listed.
    for (const t of (await serverNationalTeams())?.teams ?? []) {
      if (t.slug && (t.matches ?? TEAM_PAGE_MIN_RESULTS) >= TEAM_PAGE_MIN_RESULTS) slugs.add(t.slug);
    }
    teams = [...slugs].sort().map((slug) => ({
      url: `${BASE}/predictions/team/${slug}`,
      changeFrequency: "daily" as const,
      priority: 0.6,
    }));
  } catch {
    // As above: recoverable on the next revalidation.
  }

  return [...stat, ...hubs, ...teams, ...fixtures];
}
