import TrackRecordClient, { type TrackRecordSeed } from "./TrackRecordClient";
import { serverPicksHistory, serverLeagues } from "@/lib/serverApi";
import { TRACK_RECORD_ROWS } from "@/lib/trackRecord";
import type { Pick, League } from "@/lib/api";
import { CinematicPageShell } from "@/components/CinematicPageShell";

import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Track Record — Every Pick, Won and Lost",
  description:
    "The full settled record of BankerAI's published picks: hit rate, wins and losses, by league and by market. Nothing hidden, nothing back-dated.",
  alternates: { canonical: "/track-record" },
};

/**
 * Server component: the published record is public, identical for everyone,
 * and it is the whole point of the page — so it ships with the HTML.
 *
 * Previously a phone downloaded and hydrated 404KB of JavaScript before it
 * asked for any of this, which is why the table appeared about two seconds
 * after the shell painted.
 *
 * Both fetches fail soft: if either returns null the client fetches exactly
 * as it did before, so a cold API costs the seed, not the page.
 */
export const revalidate = 300;

interface HistoryResp {
  picks: Pick[];
  latest_graded_date?: string | null;
  pending_count?: number;
  unresolvable_count?: number;
  stored_total?: number;
  all_time?: { graded: number; hits: number; first_graded: string | null } | null;
}

export default async function TrackRecordPage() {
  const [history, leagues] = await Promise.all([
    // The whole record, so the first paint already shows the true figures
    // rather than a 500-pick sample that the client then replaces.
    // Five minutes, matching the page (a 60s read here would pull the whole
    // page back to 60s): grading lands in batches, and the client refetches.
    serverPicksHistory<HistoryResp>(TRACK_RECORD_ROWS, 300),
    serverLeagues<League[]>(),
  ]);

  const seed: TrackRecordSeed | null = history
    ? {
        picks: history.picks ?? [],
        leagues: leagues ?? [],
        grading: {
          latestGraded: history.latest_graded_date ?? null,
          pending: history.pending_count ?? 0,
          unresolvable: history.unresolvable_count ?? 0,
          stored: history.stored_total ?? 0,
          overall: history.all_time ?? null,
        },
      }
    : null;

  return (
    <CinematicPageShell variant="performance" maxWidthClassName="max-w-6xl">
      <TrackRecordClient seed={seed} />
    </CinematicPageShell>
  );
}
