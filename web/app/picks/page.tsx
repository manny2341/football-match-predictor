import PicksClient, { type PicksSeed } from "./PicksClient";
import { serverAccessToken } from "@/lib/supabaseServer";
import { serverPicksForCaller } from "@/lib/serverApi";
import { internationalBreak } from "@/lib/internationalBreak";
import type { Pick, PicksEnvelope } from "@/lib/api";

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

export default async function PicksPage() {
  const token = await serverAccessToken();
  // The break notice reads only public, hour-cached fixture lists.
  const [env, intlBreak] = await Promise.all([
    serverPicksForCaller<PicksEnvelope>(token, 30),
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
