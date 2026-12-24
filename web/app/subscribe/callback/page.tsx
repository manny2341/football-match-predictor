"use client";

import { Clock, Frown, PartyPopper } from "lucide-react";
import { Suspense, useEffect, useState } from "react";
import { track } from "@vercel/analytics";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { useSession } from "@/lib/useSession";
import { tierByKey } from "@/lib/tiers";
import { authHeader } from "@/lib/supabase";
import { whatsappLink } from "@/lib/whatsapp";

/** Tiers that mean the payment landed. */
const PAID = ["silver", "gold", "diamond"];

/**
 * Post-Paystack landing page. Verifies the transaction server-side (belt +
 * braces alongside the webhook), then shows a success or failure card.
 *
 * Paystack appends `?reference=xxx` to the callback URL. We also propagate
 * `?tier=xxx` in the callback URL we set — used purely for the UI copy.
 */
export default function SubscribeCallbackPage() {
  return (
    <Suspense fallback={<div className="max-w-md mx-auto px-4 py-16 text-center text-ink-tertiary" role="status">Loading payment confirmation…</div>}>
      <Inner />
    </Suspense>
  );
}

type State =
  | { kind: "loading" }
  /* `recurring` is absent when only the account could be asked. The page then
     says nothing about renewal: this used to read "Auto-renews monthly" for
     every payment, including one-off ones that never charge again. */
  | { kind: "success"; tier: string; amount: number | null; recurring?: boolean; expiresAt?: string }
  /* Distinct from "failed". We could not reach the server, so we do not know —
     and telling a paying customer their payment failed is the worse error. */
  | { kind: "unconfirmed" }
  | { kind: "pending" }
  | { kind: "invalid"; msg: string }
  | { kind: "failed"; msg: string };

/** "25 January 2027" in Nigerian time, or null for a date we cannot read. */
function accessDate(iso?: string): string | null {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isNaN(t) ? null : new Date(t).toLocaleDateString("en-GB", {
    day: "numeric", month: "long", year: "numeric", timeZone: "Africa/Lagos",
  });
}

function Inner() {
  const search = useSearchParams();
  const router = useRouter();
  const { user, loading: sessionLoading } = useSession();

  const reference = search.get("reference") || "";
  const tierHint  = search.get("tier") || "";
  const retryHref = PAID.includes(tierHint) ? `/subscribe/${tierHint}` : "/pricing";
  const [state, setState] = useState<State>({ kind: "loading" });

  useEffect(() => {
    if (sessionLoading) return;
    /* No reference means this page was opened directly — that IS a failure of
       the flow. No session is different: the payment may well have succeeded
       and the session simply has not restored, which is not grounds for
       telling someone their money did not arrive. */
    if (!reference) {
      setState({ kind: "invalid", msg: "No payment reference was included in this link." });
      return;
    }
    if (!user?.email) {
      setState({ kind: "unconfirmed" });
      return;
    }
    (async () => {
      const apiUrl = (process.env.NEXT_PUBLIC_API_URL || "").replace(/\/$/, "");
      const email = user.email!;

      /* Ask the account itself whether the tier landed.
       *
       * The webhook is the authority on a payment and it fires within a second
       * of the charge — independently of this page. So when verify cannot be
       * reached, the right question is not "did the payment fail" but "did the
       * upgrade happen anyway", and /me answers it. */
      const tierFromAccount = async (): Promise<string | null> => {
        try {
          const h = await authHeader();
          const r = await fetch(`${apiUrl}/me?email=${encodeURIComponent(email)}`, {
            cache: "no-store", headers: h, signal: AbortSignal.timeout(6000),
          });
          if (!r.ok) return null;
          const d = await r.json();
          return PAID.includes(d?.tier) ? d.tier : null;
        } catch { return null; }
      };

      /* Three attempts, because a phone on LTE loses one request routinely and
       * the cost of a false negative here is a customer being told their money
       * vanished. */
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          const r = await fetch(
            `${apiUrl}/subscribe/verify?reference=${encodeURIComponent(reference)}&email=${encodeURIComponent(email)}`,
            { headers: await authHeader(), signal: AbortSignal.timeout(8000) },
          );
          const d = await r.json();
          if (r.ok && d.paid && d.tier) {
            track("payment_completed", { tier: d.tier });
            setState({ kind: "success", tier: d.tier, amount: d.amount ?? null,
              recurring: typeof d.recurring === "boolean" ? d.recurring : undefined,
              expiresAt: typeof d.expires_at === "string" ? d.expires_at : undefined });
            return;
          }
          if (r.ok && d.status === "pending") { setState({ kind: "pending" }); return; }
          if (r.ok) {
            /* Paystack answered, and the answer was not success. Still check
             * the account before calling it failed — the webhook may have
             * settled it already. */
            const tier = await tierFromAccount();
            if (tier) {
              track("payment_completed", { tier });
              setState({ kind: "success", tier, amount: null });
              return;
            }
            setState({ kind: "failed", msg: `Payment ${d.status || "not confirmed"}` });
            return;
          }
        } catch {
          /* Transport failure — no verdict at all. Never report this as a
           * declined payment: a real customer paid ₦10,253, the webhook
           * upgraded them the same second, and this screen told them
           * "Payment didn't go through — Load failed". */
        }
        await new Promise((r) => setTimeout(r, 1200 * (attempt + 1)));
      }

      /* Verify never answered. Fall back to the account. */
      const tier = await tierFromAccount();
      if (tier) {
        track("payment_completed", { tier });
        setState({ kind: "success", tier, amount: null });
        return;
      }
      setState({ kind: "unconfirmed" });
    })();
  }, [reference, user?.email, sessionLoading]);

  if (state.kind === "loading" || sessionLoading) {
    return (
      <div className="max-w-md mx-auto px-4 py-16 text-center">
        <div className="card p-8 space-y-4">
          <Clock className="mx-auto animate-pulse text-ds-accent" size={36} strokeWidth={1.75} aria-hidden="true" />
          <h1 className="font-display text-h2 font-bold text-ink-primary">Confirming payment…</h1>
          <p className="text-ink-secondary text-body-sm">Talking to Paystack. Confirmation can take up to 30 seconds on a slow connection.</p>
        </div>
      </div>
    );
  }

  if (state.kind === "success") {
    const tier = tierByKey(state.tier);
    const until = accessDate(state.expiresAt);
    return (
      <div className="max-w-md mx-auto px-4 py-12">
        <div className="card p-8 space-y-4 text-center">
          <PartyPopper className="mx-auto text-ds-accent" size={44} strokeWidth={1.75} aria-hidden="true" />
          <h1 className="font-display text-h1 font-bold text-ink-primary">
            You're now {tier?.label || state.tier}
          </h1>
          <p className="text-ink-secondary text-body-sm">
            Payment confirmed. Your subscription is live and picks unlock instantly.
          </p>
          {state.amount != null && (
            <div className="text-caption text-ink-tertiary">
              Charged ₦{(state.amount / 100).toLocaleString()}.
              {state.recurring === true && " Renews monthly until you cancel."}
              {state.recurring === false && ` One-off payment, so nothing renews.${until ? ` Your access runs until ${until}.` : ""}`}
            </div>
          )}
          <div className="pt-4 flex flex-col gap-2">
            <Link
              href="/picks"
              className="inline-flex min-h-[44px] items-center justify-center bg-gradient-brand text-white font-semibold px-5 rounded-lg shadow-glow-brand hover:brightness-110 transition-all"
            >
              Go to your picks →
            </Link>
            <Link
              href="/account"
              className="inline-flex min-h-[44px] items-center justify-center text-ink-tertiary hover:text-ink-primary text-body-sm underline underline-offset-4"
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
            Paystack is still processing this payment. Come back to <Link href="/account" className="inline-flex min-h-[44px] items-center text-ds-accent underline">your account</Link> in a minute — we&apos;ll upgrade you automatically once it settles.
          </p>
        </div>
      </div>
    );
  }

  /* We never got an answer. Do NOT offer "Try again" — a customer whose money
     has already left their account must not be invited to pay twice. */
  if (state.kind === "unconfirmed") {
    return (
      <div className="max-w-md mx-auto px-4 py-12">
        <div className="card p-8 space-y-4 text-center">
          <Clock className="mx-auto text-ds-accent" size={44} strokeWidth={1.75} aria-hidden="true" />
          <h1 className="font-display text-h1 font-bold text-ink-primary">
            We couldn&apos;t confirm this yet
          </h1>
          <p className="text-ink-secondary text-body-sm leading-relaxed">
            Your connection dropped while we were checking. Do not start a second payment.
            Open your account in a minute to see whether the plan was activated; if it was not,
            contact support with the Paystack reference so we can reconcile it safely.
          </p>
          <div className="pt-4 flex flex-col gap-2">
            <Link
              href="/account"
              className="inline-flex min-h-[44px] items-center justify-center bg-gradient-brand text-white font-semibold px-5 rounded-lg shadow-glow-brand hover:brightness-110 transition-all"
            >
              Check my account
            </Link>
            <a
              href={whatsappLink(`Hi BankerAI — I paid but the confirmation page couldn't load. My email is ${user?.email || ""}.`)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[44px] items-center justify-center text-ink-tertiary hover:text-ink-primary text-body-sm underline underline-offset-4"
            >
              Message us on WhatsApp
            </a>
          </div>
        </div>
      </div>
    );
  }

  if (state.kind === "invalid") {
    return (
      <div className="max-w-md mx-auto px-4 py-12">
        <div className="card p-8 space-y-4 text-center border-ds-warn/40">
          <Frown className="mx-auto text-ds-warn" size={44} strokeWidth={1.75} aria-hidden="true" />
          <h1 className="font-display text-h1 font-bold text-ink-primary">Payment reference missing</h1>
          <p className="text-ink-secondary text-body-sm">{state.msg}</p>
          <Link href="/pricing" className="inline-flex min-h-[44px] items-center justify-center rounded-lg bg-ds-accent px-5 font-semibold text-ds-accent-fg">Back to pricing</Link>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-md mx-auto px-4 py-12">
      <div className="card p-8 space-y-4 text-center border-danger/40">
        <Frown className="mx-auto text-danger" size={44} strokeWidth={1.75} aria-hidden="true" />
        <h1 className="font-display text-h1 font-bold text-ink-primary">Payment didn't go through</h1>
        <p className="text-ink-secondary text-body-sm">{state.msg}</p>
        <div className="pt-4 flex flex-col gap-2">
          <Link
            href={retryHref}
            className="inline-flex min-h-[44px] items-center justify-center bg-gradient-brand text-white font-semibold px-5 rounded-lg shadow-glow-brand hover:brightness-110 transition-all"
          >
            Try again
          </Link>
          <Link
            href="/pricing"
            className="inline-flex min-h-[44px] items-center justify-center text-ink-tertiary hover:text-ink-primary text-body-sm underline underline-offset-4"
          >
            Back to pricing
          </Link>
        </div>
      </div>
    </div>
  );
}
