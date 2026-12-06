/**
 * The site's share-preview picture (app/opengraph-image.tsx), for pages that
 * set their own openGraph. A page's openGraph replaces the layout's whole, so
 * without this every match, team, league and day page was shared to WhatsApp
 * and X with a title and no picture (found 6 Dec 2026).
 * tests/test_share_previews.py fails when a page sets openGraph without it.
 */
export const OG_IMAGES = [
  { url: "/opengraph-image", width: 1200, height: 630, alt: "BankerAI — AI football predictions for Nigeria" },
];
