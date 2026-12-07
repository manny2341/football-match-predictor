import type { MetadataRoute } from "next";
import { SITE_URL as BASE } from "@/lib/site";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: [
          "/api/",           // internal endpoints if any land here later
          // Not "/_next/": that blocked the CSS and JavaScript every page
          // loads, so Google could not render pages as a phone does.
          // Search Console listed the stylesheets as blocked, 7 Dec 2026.
          "/settings",        // personal state — no reason to index
          "/tracker",         // personal state
          "/ds",              // internal design-system preview
          "/subscribe/",      // checkout, callback and payment state
          // In-app hand-offs (decisionHref: /predict?ctx=1&league=…&home=…).
          // Every match page links one, and Google crawled 553 of them as
          // duplicates of the gated Predictor (Search Console, 16 Nov 2026),
          // spending crawl on tools instead of the match pages.
          "/*ctx=1",
        ],
      },
    ],
    sitemap: `${BASE}/sitemap.xml`,
    host: BASE,
  };
}
