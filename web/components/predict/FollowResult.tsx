"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Mail, Check } from "lucide-react";
import { track } from "@vercel/analytics";
import { api, type Prediction } from "@/lib/api";
import { Button } from "@/components/ui/Button";

/**
 * "Email me the result" under a prediction (nigeria/result_followups.py).
 *
 * The morning after the match, the member gets the score beside the chances
 * shown here. Pressing the button is the consent, as for every optional
 * email; a signed-out visitor is sent to sign up and back to this match.
 * Domestic league matches only: the server says which with `followable`.
 */
export function FollowResult({ pred, signedIn, returnTo }: {
  pred: Prediction; signedIn: boolean; returnTo: string;
}) {
  const [followed, setFollowed] = useState(Boolean(pred.followed));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { setFollowed(Boolean(pred.followed)); setError(null); }, [pred]);

  if (!pred.followable) return null;

  async function follow() {
    setBusy(true);
    setError(null);
    try {
      await api.followMatch({ league: pred.league, home: pred.home, away: pred.away });
      setFollowed(true);
      track("match_followed", { league: pred.league });
    } catch {
      setError("Couldn't save that. Try again in a moment.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card p-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <p className="text-body-sm font-semibold text-ink-primary">
          {followed ? "We'll email you the result" : "Want the result by email?"}
        </p>
        <p className="text-caption text-ink-tertiary">
          {followed
            ? "The morning after the match: the score beside these chances."
            : "The morning after the match, with the score beside these chances. One email, nothing else."}
        </p>
        {error && <p role="alert" className="text-caption text-danger mt-1">{error}</p>}
      </div>
      {followed ? (
        <span className="inline-flex items-center gap-2 text-body-sm font-semibold text-ds-accent">
          <Check size={16} aria-hidden="true" /> Following
        </span>
      ) : signedIn ? (
        <Button type="button" variant="secondary" onClick={follow} disabled={busy}>
          <Mail size={16} aria-hidden="true" /> {busy ? "Saving…" : "Email me the result"}
        </Button>
      ) : (
        <Link
          href={`/signup?next=${encodeURIComponent(returnTo)}`}
          onClick={() => track("account_prompt_clicked", { reason: "follow_result" })}
          className="inline-flex min-h-11 items-center justify-center gap-2 rounded-ds-md border border-ds-border-strong px-4 text-ds-sm font-semibold text-ds-fg hover:bg-ds-hover transition-colors"
        >
          <Mail size={16} aria-hidden="true" /> Sign up to get the result
        </Link>
      )}
    </div>
  );
}
