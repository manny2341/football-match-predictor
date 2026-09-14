import type { MetadataRoute } from "next";
import { SITE_URL as BASE } from "@/lib/site";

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
  { path: "/help",         priority: 0.6, changeFreq: "monthly" },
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

export default function sitemap(): MetadataRoute.Sitemap {
  const now = new Date();
  return ROUTES.map((r) => ({
    url: `${BASE}${r.path}`,
    lastModified: now,
    changeFrequency: r.changeFreq,
    priority: r.priority,
  }));
}
