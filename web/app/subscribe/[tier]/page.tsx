"use client";

import { Check, PartyPopper } from "lucide-react";
import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { useSession } from "@/lib/useSession";
import { tierByKey } from "@/lib/tiers";
import { getReferredBy } from "@/lib/referrals";
import { useInstalledApp } from "@/lib/useInstalledApp";
import { authHeader } from "@/lib/supabase";
import { formatNaira } from "@/lib/pricing";

/**
 * /subscribe/[tier] — the last screen the user sees before Paystack.
 *   1. If they're not logged in → bounce to /login?next=here
 *   2. Show a confirmation card ("You're about to subscribe to Gold @ ₦3,500")
 *   3. Tap "Continue to Paystack" → backend creates the transaction → we redirect
 *      to Paystack's hosted checkout
 */
export default function SubscribeTierPage() {
  const params = useParams();
  const router = useRouter();
  const { user, loading: sessionLoading } = useSession();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const installedApp = useInstalledApp();

  const tierParam = String(params?.tier || "").toLowerCase();
  const tier = tierByKey(tierParam);
  const isPaidTier = tier && tier.key !== "free";

  useEffect(() => {
    if (sessionLoading || !tier) return;
    if (!user) {
      router.replace(`/login?next=${encodeURIComponent(`/subscribe/${tierParam}`)}`);
    }
  }, [sessionLoading, user, router, tierParam, tier]);

  // ---------------------------------------------------------------------
  // Every hook this component owns lives ABOVE the early returns below.
  //
  // These three were added underneath them. React counts hooks per render,
  // so the moment useInstalledApp() resolved — or an unknown tier param
  // became a known one — the number of hooks changed between two renders and
  // React threw, which the error boundary showed as "Something broke on that
  // page". Clicking Upgrade from a free account hit it every time.
  // ---------------------------------------------------------------------
  // What this caller will actually be charged. The public /pricing snapshot is
  // shared and cached, so it cannot answer for a grandfathered member — and
  // showing the list price to someone checkout is about to bill at their
  // locked founding rate is a worse error than showing a spinner.
  const [quote, setQuote] = useState<{
    amount_naira: number; list_price: number;
    grandfathered: boolean; founding_open: boolean;
  } | null>(null);
  const [quoteState, setQuoteState] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [quoteRetry, setQuoteRetry] = useState(0);

  // Whether USDT can actually be paid for this tier on the configured chain.
  // CryptAPI enforces a per-chain minimum; below it the deposit address is
  // issued and never settles, so offering the button is offering a dead end.
  const [usdtPayable, setUsdtPayable] = useState<boolean | null>(null);
  const [usdtReason, setUsdtReason] = useState<string | null>(null);
  // The networks we accept, and the amount, both from the server.
  //
  // The button used to hardcode "$2/$5/$15 (TRC-20)". Every part of that is
  // now wrong — the tiers are 5/10/15 and we collect on BEP-20 and Polygon —
  // so Silver advertised $2 and would have charged $5. Prices belong to the
  // server for exactly this reason; a copy in the client drifts silently.
  const [usdtChains, setUsdtChains] = useState<
    { coin: string; label: string }[]
  >([]);
  const [usdtCoin, setUsdtCoin] = useState<string | null>(null);
  const [usdtAmount, setUsdtAmount] = useState<number | null>(null);

  // Which rail the visitor already chose on the homepage, carried in ?pay=.
  //
  // Read from location rather than useSearchParams so this page does not
  // need a Suspense boundary for it. It only reorders what is offered —
  // both rails stay available here — so a missing or unreadable value
  // degrades to the existing behaviour rather than blocking checkout.
  const [preferred, setPreferred] = useState<"paystack" | "usdt" | null>(null);
  useEffect(() => {
    try {
      const v = new URLSearchParams(window.location.search).get("pay");
      if (v === "paystack" || v === "usdt") setPreferred(v);
    } catch { /* no query string is not an error */ }
  }, []);

  useEffect(() => {
    if (!tier || tier.key === "free") return;
    let cancelled = false;
    (async () => {
      try {
        const base = (process.env.NEXT_PUBLIC_API_URL || "").replace(/\/$/, "");
        const r = await fetch(`${base}/subscribe/crypto/limits`);
        if (!r.ok) throw new Error(`USDT availability check failed (${r.status})`);
        const d = await r.json();
        const row = d?.tiers?.[tier.key];
        if (cancelled || !row) return;
        // Offer only the networks this tier can actually settle on. The
        // minimum transaction differs per chain, so a tier can be payable on
        // one and impossible on another.
        const chains: { coin: string; label: string }[] = (d?.chains ?? [])
          .filter((c: { tiers?: Record<string, { payable?: boolean }> }) =>
            c?.tiers?.[tier.key]?.payable)
          .map((c: { coin: string; label?: string }) => ({
            coin: c.coin, label: c.label || c.coin,
          }));
        setUsdtChains(chains);
        setUsdtCoin((prev) => prev ?? (chains[0]?.coin ?? d?.coin ?? null));
        setUsdtAmount(typeof row.amount_usdt === "number" ? row.amount_usdt : null);
        const payable = chains.length > 0 || !!row.payable;
        setUsdtPayable(payable);
        if (!payable && d.minimum_usdt) {
          setUsdtReason(
            `USDT on ${d.label || d.coin} has a ${d.minimum_usdt} USDT minimum — this plan is $${row.amount_usdt}.`,
          );
        }
      } catch {
        if (!cancelled) {
          setUsdtPayable(false);
          setUsdtReason("USDT availability could not be confirmed right now.");
        }
      }
    })();
    return () => { cancelled = true; };
  }, [tier?.key]);

  useEffect(() => {
    if (!user?.email || !tier || tier.key === "free") return;
    let cancelled = false;
    setQuote(null);
    setQuoteState("loading");
    (async () => {
      try {
        const base = (process.env.NEXT_PUBLIC_API_URL || "").replace(/\/$/, "");
        const r = await fetch(
          `${base}/pricing/quote?tier=${tier.key}&email=${encodeURIComponent(user.email!)}`,
          { headers: await authHeader() },
        );
        if (!r.ok) throw new Error(`Price check failed (${r.status})`);
        const d = await r.json();
        if (!cancelled) {
          setQuote(d);
          setQuoteState("ready");
        }
      } catch {
        if (!cancelled) setQuoteState("error");
      }
    })();
    return () => { cancelled = true; };
  }, [user?.email, tier?.key, quoteRetry]);


  // The checkout is the choke point every purchase path funnels through, so
  // gating it here covers all twelve call sites — and any added later.
  //
  // The Play listing declares no Play Billing, which means the app must not
  // sell digital goods. Taking payment through Paystack inside the installed
  // app is precisely the pattern Google enforces against. Prices can still be
  // shown; it is the transaction that has to happen on the web.
  if (!tier) {
    return (
      <div className="max-w-md mx-auto px-4 py-16 text-center">
        <div className="card p-8">
          <h1 className="font-display text-h1 font-bold text-ink-primary mb-2">Unknown tier</h1>
          <p className="text-ink-secondary text-body-sm mb-6">
            The tier <code className="font-mono text-ink-primary">{tierParam}</code> doesn&apos;t exist.
          </p>
          <Link href="/pricing" className="inline-flex min-h-[44px] items-center text-ds-accent hover:underline">← Compare plans</Link>
        </div>
      </div>
    );
  }

  if (sessionLoading || !user) {
    return (
      <div className="max-w-md mx-auto px-4 py-16 text-center text-ink-tertiary" role="status">
        Checking your account…
      </div>
    );
  }

  if (installedApp && isPaidTier) {
    return (
      <div className="max-w-md mx-auto px-4 py-16">
        <div className="card p-8 space-y-4 text-center">
          <h1 className="font-display text-h1 font-bold text-ink-primary">
            Subscribe on the web
          </h1>
          <p className="text-body-sm text-ink-secondary leading-relaxed">
            Plans are managed at bankerai.ng in your browser. Open it there,
            subscribe, and your {tier.label} access appears here automatically
            the next time you open the app — same account, nothing to restore.
          </p>
          <p className="text-caption text-ds-subtle">
            You are signed in as {user?.email}.
          </p>
          <Link
            href="/picks"
            className="inline-flex items-center justify-center min-h-[48px] px-5 rounded-ds-md bg-ds-accent text-ds-accent-fg font-semibold"
          >
            Back to today&apos;s picks
          </Link>
        </div>
      </div>
    );
  }

  if (!isPaidTier) {
    return (
      <div className="max-w-md mx-auto px-4 py-16 text-center">
        <div className="card p-8 space-y-3">
          <PartyPopper className="mx-auto text-ds-accent" size={36} strokeWidth={1.75} aria-hidden="true" />
          <h1 className="font-display text-h1 font-bold text-ink-primary">Free tier is default</h1>
          <p className="text-ink-secondary text-body-sm">
            You already have access to the free tier — sign in and start using picks now.
          </p>
          <Link
            href="/picks"
            className="inline-flex min-h-[44px] items-center bg-gradient-brand text-white font-semibold px-5 rounded-lg shadow-glow-brand hover:brightness-110 transition-all"
          >
            Go to picks →
          </Link>
        </div>
      </div>
    );
  }

  /**
   * `recurring` picks the billing model, and with it the payment methods the
   * customer is offered. Paystack only allows a subscription to be charged to
   * a stored card, so sending a plan silently reduces checkout to card alone —
   * which is why bank transfer, the most-used channel in Nigeria, never
   * appeared. A one-off charge for the same amount offers every channel the
   * integration has enabled, and access is time-boxed to 32 days with a
   * renewal reminder, exactly like the USDT route.
   */
  async function goToPaystack(recurring: boolean) {
    if (!user) return;
    if (!quote) {
      setError("We could not confirm the current Naira price. Retry the price check before continuing.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const apiUrl = process.env.NEXT_PUBLIC_API_URL || "";
      const callbackUrl = `${window.location.origin}/subscribe/callback?tier=${tier!.key}`;
      const r = await fetch(`${apiUrl.replace(/\/$/, "")}/subscribe/checkout`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(await authHeader()) },
        body: JSON.stringify({
          email: user.email,
          tier: tier!.key,
          callback_url: callbackUrl,
          referred_by: getReferredBy(),
          recurring,
        }),
      });
      if (!r.ok) {
        const detail = await r.json().catch(() => ({}));
        throw new Error(detail.detail || `Checkout failed (${r.status})`);
      }
      const data = await r.json();
      if (!data.authorization_url) throw new Error("No checkout URL returned");
      window.location.href = data.authorization_url;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong. Try again.");
      setBusy(false);
    }
  }

  async function goToUsdt() {
    if (!user) return;
    if (!usdtPayable || usdtAmount == null || !usdtCoin) {
      setError("We could not confirm a payable USDT amount and network. Try again later or use Naira.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const apiUrl = process.env.NEXT_PUBLIC_API_URL || "";
      const r = await fetch(`${apiUrl.replace(/\/$/, "")}/subscribe/crypto/checkout`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(await authHeader()) },
        body: JSON.stringify({
          email: user.email, tier: tier!.key,
          ...(usdtCoin ? { coin: usdtCoin } : {}),
        }),
      });
      if (!r.ok) {
        const detail = await r.json().catch(() => ({}));
        throw new Error(detail.detail || `Checkout failed (${r.status})`);
      }
      const data = await r.json();
      if (!data.payment_id) throw new Error("No payment id returned");
      router.push(`/subscribe/crypto/${data.payment_id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't start USDT checkout.");
      setBusy(false);
    }
  }

  return (
    <div className="max-w-md mx-auto px-4 py-12">
      <div className="card p-8 space-y-6">
        <div className="text-center">
          <div className="text-caption text-ink-tertiary uppercase tracking-widest font-bold">
            You're subscribing as {user.email}
          </div>
          <h1 className="font-display text-h1 font-bold text-ink-primary mt-2">
            {tier.label} tier
          </h1>
          <div className="my-4 space-y-1">
            {quote && quote.amount_naira < quote.list_price && (
              <div className="text-body-sm text-ink-tertiary line-through">
                {formatNaira(quote.list_price)}/mo
              </div>
            )}
            <div className="font-display text-hero text-brand-gradient font-extrabold">
              {quote
                ? `${formatNaira(quote.amount_naira)}/mo`
                : quoteState === "error"
                  ? "Price unavailable"
                  : "Checking current price…"}
            </div>
            {quote && quote.amount_naira < quote.list_price && (
              <div className="text-caption text-ds-accent font-semibold">
                {quote.grandfathered
                  ? "Your founding rate — locked while you stay subscribed"
                  : "Founding rate — locked while you stay subscribed"}
              </div>
            )}
          </div>
          <div className="text-ink-secondary text-body-sm">{tier.picks_per_day}</div>
          {quoteState === "error" && (
            <div className="mt-3 rounded-lg border border-ds-warn/40 bg-ds-warn/10 p-3 text-body-sm text-ink-secondary" role="alert">
              We will not guess a price that could differ from checkout.
              <button type="button" onClick={() => setQuoteRetry((n) => n + 1)} className="ml-1 inline-flex min-h-[44px] items-center font-semibold text-ds-accent underline underline-offset-2">
                Retry price check
              </button>
            </div>
          )}
        </div>

        <ul className="space-y-2 border-t border-outline-subtle pt-5">
          {tier.features.map((f) => (
            <li key={f} className="pl-6 relative text-body-sm text-ink-primary">
              <span className="absolute left-0 text-ds-accent"><Check size={16} strokeWidth={2} aria-hidden="true" /></span>
              {f}
            </li>
          ))}
        </ul>

        <div className="space-y-3">
          {/* Carried from the homepage selector. It reorders emphasis only —
              both rails stay on this page, because someone who picked wrong
              (or landed here directly) must still be able to switch without
              going back. */}
          {preferred === "usdt" && (
            <p className="rounded-lg border border-ds-accent/40 bg-ds-accent/10 px-3 py-2 text-caption text-ink-secondary">
              You chose to pay in <b className="text-ink-primary">USDT</b>.
              Naira options are below if you would rather use them.
            </p>
          )}
          {/* Two Naira routes, because the payment method follows from the
              billing model and the customer is the only one who knows which
              they can actually use. The method is named on the button rather
              than discovered on Paystack's page: someone with no card that
              works online should not have to start a checkout to find out. */}
          <button
            type="button"
            onClick={() => goToPaystack(true)}
            disabled={busy || !quote}
            className={
              preferred === "usdt"
                ? "w-full bg-surface-base border border-outline-strong text-ink-primary font-semibold py-3 rounded-lg hover:border-ng-green transition-all disabled:opacity-50"
                : "w-full bg-gradient-brand text-white font-semibold py-3 rounded-lg shadow-glow-brand hover:brightness-110 transition-all disabled:opacity-50"
            }
          >
            <span className="block">
              {busy ? "Redirecting…" : quote ? `Subscribe monthly · ${formatNaira(quote.amount_naira)}/mo` : "Checking monthly price…"}
            </span>
            <span className="block text-caption font-normal opacity-90">
              Card only · renews automatically
            </span>
          </button>
          <button
            type="button"
            onClick={() => goToPaystack(false)}
            disabled={busy || !quote}
            className="w-full bg-surface-base border border-outline-strong text-ink-primary font-semibold py-3 rounded-lg hover:border-ng-green transition-all disabled:opacity-50"
          >
            <span className="block">
              {busy ? "Redirecting…" : quote ? `Pay once · ${formatNaira(quote.amount_naira)}` : "Checking one-off price…"}
            </span>
            <span className="block text-caption font-normal text-ink-tertiary">
              Bank transfer, USSD or card · 32 days, no auto-renew
            </span>
          </button>
          {usdtPayable === null ? (
            <p className="text-caption text-ink-tertiary text-center" role="status">Checking USDT availability…</p>
          ) : usdtPayable === false ? (
            <p className="text-caption text-ink-tertiary text-center leading-snug">
              {usdtReason} Pay with Naira above, or choose a higher plan.
            </p>
          ) : (
          <div className="space-y-2">
            {usdtChains.length > 1 && (
              <div className="flex gap-2">
                {usdtChains.map((c) => (
                  <button
                    key={c.coin}
                    type="button"
                    onClick={() => setUsdtCoin(c.coin)}
                    aria-pressed={usdtCoin === c.coin}
                    className={
                      "flex-1 min-h-[44px] text-caption py-2 rounded-lg border transition-colors " +
                      (usdtCoin === c.coin
                        ? "border-ng-green text-ink-primary"
                        : "border-outline-strong text-ink-tertiary hover:text-ink-primary")
                    }
                  >
                    {c.label.replace(/^USDT on /, "")}
                  </button>
                ))}
              </div>
            )}
            <button
              type="button"
              onClick={goToUsdt}
              disabled={busy || usdtAmount == null || !usdtCoin}
              className={
                preferred === "usdt"
                  ? "w-full bg-gradient-brand text-white font-semibold py-3 rounded-lg shadow-glow-brand hover:brightness-110 transition-all disabled:opacity-50"
                  : "w-full bg-surface-base border border-outline-strong text-ink-primary font-semibold py-3 rounded-lg hover:border-ng-green transition-all disabled:opacity-50"
              }
            >
              <span className="block">
                {busy
                  ? "Preparing…"
                  : `Pay with USDT${usdtAmount != null ? ` · $${usdtAmount}` : ""}`}
              </span>
              {!busy && usdtCoin && (
                <span className="block text-caption font-normal text-ink-tertiary">
                  {usdtChains.find((c) => c.coin === usdtCoin)?.label ?? usdtCoin}
                </span>
              )}
            </button>
          </div>
          )}
          <Link
            href="/pricing"
            className="flex min-h-[44px] items-center justify-center text-center text-ink-tertiary hover:text-ink-primary text-body-sm underline underline-offset-4"
          >
            ← Compare tiers
          </Link>
        </div>

        {error && (
          <div className="text-danger text-body-sm bg-danger/10 border border-danger/30 rounded-lg px-3 py-2" role="alert">
            {error}
          </div>
        )}

        <div className="pt-4 border-t border-outline-subtle text-caption text-ink-tertiary text-center leading-relaxed">
          {/* The Paystack sandbox card used to follow this line — number, CVV,
              PIN and OTP, plus the words "Test mode" — on a page that has been
              taking real payments since the gateway was approved. */}
          Payment powered by <b className="text-ink-secondary">Paystack</b>.
          Monthly subscriptions can be cancelled any time from{" "}
          <Link href="/account" className="inline-flex min-h-[44px] items-center underline">your account</Link>. One-off
          payments simply expire — we email you before they do.
        </div>
      </div>
    </div>
  );
}
