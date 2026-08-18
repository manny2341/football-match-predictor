"use client";

import { Clock, Frown, PartyPopper } from "lucide-react";
import { Suspense, useEffect, useState } from "react";
import { track } from "@vercel/analytics";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { useSession } from "@/lib/useSession";
import { tierByKey } from "@/lib/tiers";

/**
 * Post-Paystack landing page. Verifies the transaction server-side (belt +
 * braces alongside the webhook), then shows a success or failure card.
 *
 * Paystack appends `?reference=xxx` to the callback URL. We also propagate
 * `?tier=xxx` in the callback URL we set — used purely for the UI copy.
 */
export default function SubscribeCallbackPage() {
  return (
    <Suspense fallback={<div className="max-w-md mx-auto px-4 py-16 text-center text-ink-tertiary">Loading…</div>}>
      <Inner />
    </Suspense>
  );
}

type State =
  | { kind: "loading" }
  | { kind: "success"; tier: string; amount: number | null }
  | { kind: "pending" }
  | { kind: "failed"; msg: string };

function Inner() {
  const search = useSearchParams();
  const router = useRouter();
  const { user, loading: sessionLoading } = useSession();

  const reference = search.get("reference") || "";
  const tierHint  = search.get("tier") || "";
  const [state, setState] = useState<State>({ kind: "loading" });

  useEffect(() => {
    if (sessionLoading) return;
    if (!reference || !user?.email) {
      setState({ kind: "failed", msg: "Missing reference or session." });
      return;
    }
    (async () => {
      try {
        const apiUrl = process.env.NEXT_PUBLIC_API_URL || "";
        const r = await fetch(
          `${apiUrl.replace(/\/$/, "")}/subscribe/verify?reference=${encodeURIComponent(reference)}&email=${encodeURIComponent(user.email!)}`,
        );
        const d = await r.json();
        if (!r.ok) {
          setState({ kind: "failed", msg: d.detail || "Verification failed." });
          return;
        }
        if (d.paid && d.tier) {
          // The end of the funnel the whole redesign was built to measure:
          // visitor -> prediction -> account -> payment.
          track("payment_completed", { tier: d.tier });
          setState({ kind: "success", tier: d.tier, amount: d.amount ?? null });
        } else if (d.status === "pending") {
          setState({ kind: "pending" });
        } else {
          setState({ kind: "failed", msg: `Payment ${d.status || "not confirmed"}` });
        }
      } catch (e) {
        setState({ kind: "failed", msg: e instanceof Error ? e.message : "Network error" });
      }
    })();
  }, [reference, user?.email, sessionLoading]);

  if (state.kind === "loading" || sessionLoading) {
    return (
      <div className="max-w-md mx-auto px-4 py-16 text-center">
        <div className="card p-8 space-y-4">
          <div className="text-4xl animate-pulse"><Clock size={16} strokeWidth={2} aria-hidden="true" /></div>
          <h1 className="font-display text-h2 font-bold text-ink-primary">Confirming payment…</h1>
          <p className="text-ink-secondary text-body-sm">Talking to Paystack. This takes ~2 seconds.</p>
        </div>
      </div>
    );
  }

  if (state.kind === "success") {
    const tier = tierByKey(state.tier);
    return (
      <div className="max-w-md mx-auto px-4 py-12">
        <div className="card p-8 space-y-4 text-center">
          <div className="text-5xl"><PartyPopper size={16} strokeWidth={2} aria-hidden="true" /></div>
          <h1 className="font-display text-h1 font-bold text-ink-primary">
            You're now {tier?.label || state.tier}
          </h1>
          <p className="text-ink-secondary text-body-sm">
            Payment confirmed. Your subscription is live and picks unlock instantly.
          </p>
          {state.amount != null && (
            <div className="text-caption text-ink-tertiary">
              Charged ₦{(state.amount / 100).toLocaleString()}. Auto-renews monthly.
            </div>
          )}
          <div className="pt-4 flex flex-col gap-2">
            <Link
              href="/picks"
              className="bg-gradient-brand text-white font-semibold px-5 py-2.5 rounded-lg shadow-glow-brand hover:brightness-110 transition-all"
            >
              Go to your picks →
            </Link>
            <Link
              href="/account"
              className="text-ink-tertiary hover:text-ink-primary text-body-sm underline underline-offset-4"
            >
              Manage subscription
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (state.kind === "pending") {
    return (
      <div className="max-w-md mx-auto px-4 py-12">
        <div className="card p-8 space-y-4 text-center">
          <div className="text-5xl">⏳</div>
          <h1 className="font-display text-h1 font-bold text-ink-primary">Almost there</h1>
          <p className="text-ink-secondary text-body-sm">
            Paystack is still processing this payment. Come back to <Link href="/account" className="text-ds-accent underline">your account</Link> in a minute — we'll upgrade you automatically once it settles.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-md mx-auto px-4 py-12">
      <div className="card p-8 space-y-4 text-center border-danger/40">
        <div className="text-5xl"><Frown size={16} strokeWidth={2} aria-hidden="true" /></div>
        <h1 className="font-display text-h1 font-bold text-ink-primary">Payment didn't go through</h1>
        <p className="text-ink-secondary text-body-sm">{state.msg}</p>
        <div className="pt-4 flex flex-col gap-2">
          <Link
            href={tierHint ? `/subscribe/${tierHint}` : "/pricing"}
            className="bg-gradient-brand text-white font-semibold px-5 py-2.5 rounded-lg shadow-glow-brand hover:brightness-110 transition-all"
          >
            Try again
          </Link>
          <Link
            href="/pricing"
            className="text-ink-tertiary hover:text-ink-primary text-body-sm underline underline-offset-4"
          >
            Back to pricing
          </Link>
        </div>
      </div>
    </div>
  );
}
