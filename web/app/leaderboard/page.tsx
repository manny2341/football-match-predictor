import LeaderboardClient from "./LeaderboardClient";
import { serverLeaderboard } from "@/lib/serverApi";
import { CinematicPageShell } from "@/components/CinematicPageShell";

import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "League Leaderboard",
  description:
    "Which leagues and markets the BankerAI model actually performs best in, ranked on settled picks only.",
  alternates: { canonical: "/leaderboard" },
};

/**
 * Server component: fetches the board so the first paint already contains it.
 *
 * The page was fully client-rendered, so a phone downloaded and hydrated the
 * bundle before it even asked for the data — the table appeared roughly two
 * seconds after the shell. This is public data, identical for every visitor,
 * so it can be fetched here and cached.
 *
 * If the fetch fails the client renders exactly as before; nothing depends on
 * this succeeding.
 */
export const revalidate = 60;

export default async function LeaderboardPage() {
  const initial = await serverLeaderboard<never>();
  return (
    <CinematicPageShell variant="performance" maxWidthClassName="max-w-6xl">
      <LeaderboardClient initial={initial} />
    </CinematicPageShell>
  );
}
