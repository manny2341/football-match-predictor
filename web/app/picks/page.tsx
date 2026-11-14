import PicksClient, { type PicksSeed } from "./PicksClient";
import { serverAccessToken } from "@/lib/supabaseServer";
import { serverPicksForCaller } from "@/lib/serverApi";
import { internationalBreak } from "@/lib/internationalBreak";
import type { Pick, PicksEnvelope } from "@/lib/api";
import { TIERS } from "@/lib/tiers";

import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Today's AI Football Picks",
  description:
    "Today's model-published football picks with an estimated chance and fair odds, across 35 leagues. Every pick is recorded before kickoff and graded on the public track record.",
  alternates: { canonical: "/picks" },
};

/**
 * Server component: identify the reader, fetch THEIR picks, ship them in the
 * HTML.
 *
 * Before this, a phone downloaded 404KB of JavaScript, hydrated React, found
 * the Supabase session and only then requested picks — measured at ~2.2s
 * before the first request even left, on a throttled Pixel 5. The predictions
 * are what people open this page for, so they should not be the last thing to
 * arrive.
 *
 * force-dynamic is not optional. This response is personal: the number of
 * picks depends on the caller's tier. Caching it would serve one subscriber's
 * slate to another — a worse version of the tier hole closed earlier this
 * week. Every layer is told not to store it: force-dynamic here, no-store on
 * the fetch, and no revalidate.
 *
 * Fails soft. No session, a cold API or a slow response all yield a null seed,
 * and the client fetches exactly as it did before.
 */
export const dynamic = "force-dynamic";
export const revalidate = 0;

/**
 * How many picks to ask for per match day: the largest allowance any plan
 * has (Diamond's 80 on a Saturday or Sunday). The API caps every caller at
 * their own plan, so asking for more is safe. Asking for 30, as this did,
 * capped a Diamond reader's first paint at 30 a day until the browser
 * refetched and the list jumped to 80.
 */
const SEED_PICKS_PER_DAY = Math.max(
  ...TIERS.map((t) => t.weekend_picks_per_day ?? Number.parseInt(t.picks_per_day, 10)),
);

export default async function PicksPage() {
  const token = await serverAccessToken();
  // The break notice reads only public, hour-cached fixture lists.
  const [env, intlBreak] = await Promise.all([
    serverPicksForCaller<PicksEnvelope>(token, SEED_PICKS_PER_DAY),
    internationalBreak(),
  ]);

  const seed: PicksSeed | null = env
    ? {
        picks: (env.picks ?? []) as Pick[],
        envelope: env,
        // Only trust a tier the API resolved from a verified token. Without
        // one it answers "waitlist", which must not be shown to a paying
        // reader as though it were their plan.
        tier:
          token && env.tier && env.tier !== "waitlist"
            ? { tier: env.tier, label: env.tier_label || env.tier }
            : null,
      }
    : null;

  return <PicksClient seed={seed} intlBreak={intlBreak} />;
}
