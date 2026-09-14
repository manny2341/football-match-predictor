---
name: seo-audit
description: Audit this repo's Next.js app for SEO defects — sitemap/robots consistency, per-route metadata and canonical coverage, structured data, social cards, and indexing policy on generated URL spaces. Use when asked about SEO, search traffic, indexing, metadata, sitemaps, robots.txt, Open Graph cards, or why pages are not ranking.
---

# SEO audit

Checks the `web/` Next.js App Router project. Report findings with evidence —
file and line, or the live response — never an assertion on its own.

## 1. Sitemap and robots must agree

`web/app/sitemap.ts` lists URLs you are ASKING Google to index.
`web/app/robots.ts` lists URLs you are FORBIDDING it to fetch.

A URL in both is a contradiction that Search Console reports as
"Submitted URL blocked by robots.txt", and it spends crawl budget on an
argument with itself.

```bash
cd web && python3 - <<'PY'
import re, pathlib
sm = pathlib.Path("app/sitemap.ts").read_text()
rb = pathlib.Path("app/robots.ts").read_text()
paths   = re.findall(r'path:\s*"([^"]+)"', sm)
blocked = [b for b in re.findall(r'"(/[^"]*)"', rb.split("disallow")[1])] if "disallow" in rb else []
for p in paths:
    for b in blocked:
        if p.rstrip("/") == b.rstrip("/") or (b.endswith("/") and p.startswith(b)):
            print(f"CONTRADICTION: {p} is submitted and disallowed")
PY
```

Also flag indexable, user-facing routes that are MISSING from the sitemap.

## 2. Every indexable route needs its own title, description and canonical

A route inheriting the root title competes with every other route for the same
snippet. Map coverage across all pages:

```bash
cd web && for f in $(find app -name "page.tsx" | sort); do
  d=$(dirname "$f" | sed 's|^app||'); [ -z "$d" ] && d="/"
  m="MISSING"; c="-"
  grep -q "export const metadata\|generateMetadata" "$f" && m="ok"
  grep -q "canonical" "$f" && c="ok"
  grep -q '"use client"' "$f" && m="$m/client"
  printf "%-34s meta=%-12s canonical=%s\n" "$d" "$m" "$c"
done
```

**A `"use client"` page cannot export metadata at all** — Next silently drops
it. The fix is a server `page.tsx` that exports metadata and renders the client
component as a child. Treat every `client` row on an indexable route as a
defect, not a limitation.

## 3. Social cards

`twitter:card: "summary_large_image"` with no image resolves to a reserved,
empty slot — worse than declaring nothing. Verify the image exists in the
LIVE response, not just in source:

```bash
curl -s https://bankerai.ng | grep -oE '<meta (property|name)="(og|twitter):[a-z:]*" content="[^"]{0,80}'
curl -s -o /dev/null -w 'og image: %{http_code}\n' https://bankerai.ng/opengraph-image
```

## 4. Generated URL spaces must be noindex

Any route whose parameter is a token, hash or encoded payload is UNBOUNDED.
Indexing it produces thin near-duplicate pages that compete with the real page
for the same query. Use `robots: { index: false, follow: true }` — not indexed,
but link equity still flows.

Find them: any `[param]` route where the param is not a human-readable slug.

## 5. Structured data

- `sameAs` is for profiles of this entity on OTHER sites. Pointing it at your
  own pages claims nothing. Empty beats wrong — it is a claim Search checks.
- Check what is absent as well as what is present: `SportsEvent` on fixture
  pages, `FAQPage` on help content, `Product`/`Offer` on pricing,
  `BreadcrumbList` on nested routes.

## 6. Scale, which is usually the real finding

Hygiene fixes rarely move traffic. Count indexable routes:

```bash
cd web && find app -name "page.tsx" | wc -l
```

If that number is in the tens while competitors have hundreds of thousands of
pages, no amount of metadata polish will close the gap. The finding to report
is the missing programmatic surface — one page per fixture, team or league,
each targeting a long-tail query — not another tweak to the homepage title.

## Reporting

Lead with the defect that costs the most traffic, not the one that is easiest
to fix. Separate "broken" (contradictions, missing images, dropped metadata)
from "absent" (pages that do not exist yet), and say plainly which category
each finding is in. Verify every fix against the live site after deploying.
