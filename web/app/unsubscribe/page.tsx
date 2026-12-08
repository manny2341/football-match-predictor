"use client";

import Link from "next/link";
import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { API_BASE } from "@/lib/pricing";
import { SUPPORT_EMAIL, supportMailto } from "@/lib/site";

/**
 * Where an offer email's "Don't send me offers like this" link lands.
 *
 * It asks for one tap rather than acting on page load: mail scanners and
 * link previews open every link in an email, and a GET that unsubscribed
 * would opt people out who never clicked. Mail clients that support
 * one-click unsubscribe POST to the API directly (List-Unsubscribe-Post).
 *
 * The link carries an account id and a signature, never an address.
 */
function Unsubscribe() {
  const params = useSearchParams();
  const u = params.get("u") ?? "";
  const t = params.get("t") ?? "";
  const [state, setState] = useState<"idle" | "busy" | "done" | "bad" | "failed">(
    /^\d+$/.test(u) && /^[0-9a-f]{8,64}$/.test(t) ? "idle" : "bad",
  );

  const stop = async () => {
    setState("busy");
    try {
      const r = await fetch(`${API_BASE}/offers/unsubscribe?u=${encodeURIComponent(u)}&t=${encodeURIComponent(t)}`, {
        method: "POST",
        signal: AbortSignal.timeout(15_000),
      });
      setState(r.ok ? "done" : r.status === 403 ? "bad" : "failed");
    } catch {
      setState("failed");
    }
  };

  return (
    <div className="mx-auto max-w-lg px-4 py-16">
      <div className="rounded-ds-lg border border-ds-border bg-ds-raised p-6 space-y-4">
        <h1 className="font-display text-ds-lg font-bold text-ds-fg">Stop offer emails</h1>
        {state === "done" ? (
          <p className="text-ds-sm text-ds-muted" role="status">
            Done. We won&apos;t send you offers about BankerAI plans again. Sign-in codes,
            payment receipts and account notices still arrive, because your account needs them.
          </p>
        ) : state === "bad" ? (
          <p className="text-ds-sm text-ds-muted" role="alert">
            This link isn&apos;t valid. Use the link in the email again, or email{" "}
            <a className="text-ds-accent underline" href={supportMailto("Stop offer emails")}>{SUPPORT_EMAIL}</a>{" "}
            and we&apos;ll do it for you.
          </p>
        ) : (
          <>
            <p className="text-ds-sm text-ds-muted">
              Tap below and we&apos;ll stop emailing you offers about BankerAI plans. Sign-in
              codes, payment receipts and account notices are not affected.
            </p>
            <button
              type="button"
              onClick={stop}
              disabled={state === "busy"}
              className="inline-flex min-h-11 items-center rounded-ds-md bg-ds-accent px-4 text-ds-sm font-semibold text-ds-accent-fg hover:brightness-110 disabled:opacity-60"
            >
              {state === "busy" ? "Stopping…" : "Stop offer emails"}
            </button>
            {state === "failed" ? (
              <p className="text-ds-sm text-ds-warn" role="alert">That didn&apos;t go through. Please try again.</p>
            ) : null}
          </>
        )}
        <p className="text-ds-xs text-ds-subtle">
          <Link href="/privacy#how-we-use-it" className="underline">How we use your data</Link>
        </p>
      </div>
    </div>
  );
}

export default function UnsubscribePage() {
  return (
    <Suspense fallback={null}>
      <Unsubscribe />
    </Suspense>
  );
}
