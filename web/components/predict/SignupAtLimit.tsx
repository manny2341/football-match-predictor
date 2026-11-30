"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { track } from "@vercel/analytics";
import { GOOGLE_BUTTON } from "@/components/ui";
import { GoogleMark, inEmbeddedBrowser, startGoogleSignIn } from "@/components/auth/google";

/**
 * What an anonymous visitor sees when their free predictions for the day are
 * spent: the sign-up itself, not a link to a sign-up page.
 *
 * In the 30 days to 30 Nov 2026, 47 signed-out visitors hit this limit and
 * the site gained 51 accounts in all. The old card linked to /signup, a
 * second page with its own heading and form, and lost the match they had
 * been looking at. Continue with Google now starts here, and every way in
 * brings the reader back to the same match on Predict.
 */
export function SignupAtLimit({ limit, perDay, next }: { limit: number; perDay: number; next: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Read after mount: the server has no user agent to render from.
  const [embedded, setEmbedded] = useState(false);
  useEffect(() => setEmbedded(inEmbeddedBrowser()), []);

  async function google() {
    setBusy(true);
    setError(null);
    track("account_prompt_clicked", { reason: "anon_limit_reached", method: "google" });
    try {
      await startGoogleSignIn(next);
      // The browser is leaving for Google: stay busy so it isn't pressed twice.
    } catch {
      setError("Google sign-in didn't start. Try again, or sign up with your email.");
      setBusy(false);
    }
  }

  return (
    <div className="mt-6 card p-7 border border-ng-green/40 bg-gradient-glow space-y-4 animate-slide-up">
      <div className="text-center space-y-2">
        <h2 className="font-display text-h2 font-bold text-ink-primary">
          That was your {limit} free prediction{limit === 1 ? "" : "s"}
        </h2>
        <p className="text-ink-secondary text-body-sm max-w-sm mx-auto leading-relaxed">
          Create a free account to run <b className="text-ink-primary">{perDay} a day</b>. No card,
          and it stays free. You come straight back to this match.
        </p>
      </div>

      <div className="max-w-sm mx-auto space-y-3">
        {embedded ? (
          <p className="text-body-sm text-ink-secondary bg-surface-base border border-outline-subtle rounded-lg px-3 py-2 leading-relaxed">
            Google sign-in doesn&apos;t work inside this app&apos;s browser. Open bankerai.ng in Chrome
            or Safari to use it, or sign up with your email.
          </p>
        ) : (
          <button type="button" onClick={google} disabled={busy} className={GOOGLE_BUTTON}>
            <GoogleMark />
            {busy ? "Opening Google…" : "Continue with Google"}
          </button>
        )}
        {error && <p role="alert" className="text-body-sm text-danger">{error}</p>}
        <Link
          href={`/signup?next=${encodeURIComponent(next)}`}
          onClick={() => track("account_prompt_clicked", { reason: "anon_limit_reached", method: "email" })}
          className="motion-press flex items-center justify-center min-h-[48px] px-5 rounded-ds-md border border-ds-border-strong text-ds-fg text-ds-sm font-semibold hover:bg-ds-hover transition-colors"
        >
          Sign up with email
        </Link>
        <Link
          href="/picks"
          className="flex items-center justify-center min-h-11 text-ds-sm text-ds-muted underline underline-offset-4 hover:text-ds-fg"
        >
          Or see today&apos;s picks
        </Link>
      </div>
      <p className="text-center text-ds-xs text-ds-muted">Takes about 10 seconds. 18+.</p>
    </div>
  );
}
