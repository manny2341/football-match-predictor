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
          "/_next/",
          "/settings",        // personal state — no reason to index
          "/tracker",         // personal state
          "/ops",             // internal maintenance dashboard
          "/ds",              // internal design-system preview
          "/subscribe/",      // checkout, callback and payment state
        ],
      },
    ],
    sitemap: `${BASE}/sitemap.xml`,
    host: BASE,
  };
}
