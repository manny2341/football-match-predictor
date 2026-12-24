import HomeClient from "./HomeClient";
import { serverBankerOfTheDay, serverPicksHistory, serverPublicPicks } from "@/lib/serverApi";
import type { Pick, PicksEnvelope, PicksHistoryResponse } from "@/lib/api";
import { isHalloween } from "@/lib/season";
import { predictionBoard } from "@/lib/predictionBoard";
import { internationalBreak } from "@/lib/internationalBreak";
import { dayCounts } from "@/lib/fixtureLists";
import { COUNTRY_ALTERNATES } from "@/lib/countryPages";
import type { Metadata } from "next";

// The homepage is the Nigerian (and default) member of the hreflang set
// whose other members are /gh, /ke, /ug and /za (lib/countryPages.ts). Every member
// must list the same alternates, or search engines ignore the set.
export const metadata: Metadata = {
  alternates: { canonical: "/", languages: COUNTRY_ALTERNATES },
};

/**
 * Server component: put a real prediction in the HTML.
 *
 * The homepage leads with a published prediction, and fetching it on the
 * client cost 0.294 CLS — the card is 681px on a 360px phone and 470px on
 * desktop, so no fixed-height skeleton can reserve the right space at every
 * width. Seeding it server-side removes the shift entirely rather than
 * approximating it, and the visitor sees the prediction in the first paint
 * instead of after hydration.
 *
 * Same pattern as /picks. Public slate only — never the caller's personalised
 * one — so this stays cacheable and no one is served another reader's picks.
 */
export const revalidate = 60;

export default async function Home() {
  const [env, history, board, intlBreak, days, bankerDay] = await Promise.all([
    serverPublicPicks<PicksEnvelope | Pick[]>(5),
    // The live record strip and the latest results, in the HTML.
    serverPicksHistory<PicksHistoryResponse>(30),
    // The next matches with the model's chances: the phone homepage shows
    // these right under its button (components/home/PredictionBoard.tsx).
    predictionBoard().catch(() => []),
    // On an international break, say why there are few picks and what is on.
    internationalBreak(),
    // How many matches are on today, tomorrow and this weekend, for the
    // links to the day pages.
    dayCounts().catch(() => null),
    // Today's Banker of the Day, linked from the homepage (it was footer-only).
    serverBankerOfTheDay(),
  ]);
  const list = Array.isArray(env) ? env : env?.picks;
  const seedPick = list?.[0] ?? null;
  // Read per render, and the page revalidates every 60 seconds, so the
  // theme comes off within a minute of midnight without a deploy.
  return <HomeClient seedPick={seedPick} seedHistory={history} board={board} intlBreak={intlBreak} dayCounts={days} banker={bankerDay?.banker ?? null} halloween={isHalloween()} />;
}
