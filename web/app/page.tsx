import HomeClient from "./HomeClient";
import { serverPublicPicks } from "@/lib/serverApi";
import type { Pick, PicksEnvelope } from "@/lib/api";
import { isHalloween } from "@/lib/season";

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
  const env = await serverPublicPicks<PicksEnvelope | Pick[]>(5);
  const list = Array.isArray(env) ? env : env?.picks;
  const seedPick = list?.[0] ?? null;
  // Read per render, and the page revalidates every 60 seconds, so the
  // theme comes off within a minute of midnight without a deploy.
  return <HomeClient seedPick={seedPick} halloween={isHalloween()} />;
}
