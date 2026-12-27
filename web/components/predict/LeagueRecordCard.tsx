"use client";

import { Trophy } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Card, CardHeader } from "@/components/ui/Card";
import { api } from "@/lib/api";
import { describeRecord, type LeagueRecord } from "../../../shared/leagueRecord";

/** How our published picks have done in this competition. Mount with a key per
 *  league. */
export function LeagueRecordCard({ league }: { league: string }) {
  const [record, setRecord] = useState<LeagueRecord | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setFailed(false);
    api.leagueRecord(league)
      .then((next) => { if (!cancelled) setRecord(next); })
      .catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, [league, attempt]);

  const text = record ? describeRecord(record) : null;
  return (
    <Card as="section">
      <CardHeader title="Our record in this competition" icon={Trophy} headingLevel="h2" />
      {failed ? (
        <div role="status" className="flex flex-wrap items-center justify-between gap-2 text-ds-sm text-ds-muted">
          <span>Our record didn&apos;t load.</span>
          <button type="button" onClick={() => setAttempt((n) => n + 1)}
            className="min-h-11 rounded-ds-md px-3 font-semibold text-ds-accent hover:bg-ds-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ds-accent">
            Reload the record
          </button>
        </div>
      ) : !text ? (
        <div role="status" aria-label="Loading our record" className="h-16 animate-pulse rounded-ds-md bg-ds-hover" />
      ) : (
        <>
          <p className="text-ds-sm font-medium leading-relaxed text-ds-fg">{text.headline}</p>
          {text.detail && <p className="mt-1 text-ds-xs leading-relaxed text-ds-subtle">{text.detail}</p>}
          <Link href="/leaderboard"
            className="mt-1 inline-flex min-h-11 items-center text-ds-sm font-semibold text-ds-accent underline-offset-2 hover:underline">
            Compare every league
          </Link>
        </>
      )}
    </Card>
  );
}
