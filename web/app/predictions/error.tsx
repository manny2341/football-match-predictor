"use client";

import Link from "next/link";
import { Button } from "@/components/ui";

/**
 * Shown when a match or team page throws because a schedule feed did not
 * answer. Those pages are kept for an hour once rendered, so they throw
 * instead of rendering an "unavailable" page that would be stored; Next then
 * keeps serving the last good copy, and only a page with no copy yet lands
 * here. Error output is never cached, so the next request tries again.
 */
export default function PredictionsError({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="max-w-3xl mx-auto px-4 py-10 space-y-6">
      <h1 className="font-display text-h1 font-bold text-ink-primary">
        Fixtures temporarily unavailable
      </h1>
      <div role="alert" className="card p-6 space-y-4">
        <p className="text-body-sm text-ink-secondary">
          A schedule feed did not respond, so BankerAI cannot confirm this page right now. This is
          not a statement that the fixture or team has no matches.
        </p>
        <Button type="button" variant="primary" onClick={reset}>
          Try again
        </Button>
      </div>
      <Link href="/predictions" className="inline-flex min-h-11 items-center text-ink-tertiary hover:text-ink-primary underline underline-offset-4">
        ← All upcoming fixtures
      </Link>
    </div>
  );
}
