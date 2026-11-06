"use client";

import { CalendarDays, Check, CreditCard, Landmark, PartyPopper, Wallet, type LucideIcon } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { useSession } from "@/lib/useSession";
import { formatPickAllowance, tierByKey } from "@/lib/tiers";
import { getReferredBy } from "@/lib/referrals";
import { useInstalledApp } from "@/lib/useInstalledApp";
import { authHeader } from "@/lib/supabase";
import { formatNaira } from "@/lib/pricing";

type PaymentChoice = "recurring" | "oneoff" | "week" | "usdt";

const PAYMENT_OPTIONS: {
  id: PaymentChoice;
  title: string;
  detail: string;
  badge: string;
  Icon: LucideIcon;
}[] = [
  {
    id: "recurring",
    title: "Monthly subscription",
    detail: "Card or eligible Google Pay · renews automatically · cancel from your account",
    badge: "Automatic",
    Icon: CreditCard,
  },
  {
    id: "oneoff",
    title: "Pay once",
    detail: "Transfer, USSD, card or eligible Google Pay · 32 days · no auto-renewal",
    badge: "Recommended",
    Icon: Landmark,
  },
  {
    id: "week",
    title: "Week Pass",
    // The day count is filled in from the server's quote at render time.
    detail: "Transfer, USSD, card or eligible Google Pay · {days} days · no auto-renewal",
    badge: "Try a week",
    Icon: CalendarDays,
  },
  {
    id: "usdt",
    title: "Pay with USDT",
    detail: "For customers outside Nigeria · 32 days · no card needed",
    badge: "International",
    Icon: Wallet,
  },
];

/** A v4 UUID. `randomUUID` is missing from WebViews older than Chrome 92. */
function newIdempotencyKey(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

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
  // `busy` disables the buttons, but only after React re-renders; two taps
  // inside one frame both started a checkout. A ref is set synchronously, so
  // the second tap returns before it reaches the network.
  const checkoutInFlight = useRef(false);
  // The ref stops a double tap. It cannot stop a retry whose first response
  // was lost on the network, so each checkout attempt also carries an
  // Idempotency-Key the server replays instead of opening a second charge.
  // A retry of the same request reuses the key; any change of plan, duration
  // or network is a new attempt with a new key.
  const checkoutAttempt = useRef<{ request: string; key: string } | null>(null);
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
    /** Null when this plan has no Week Pass on sale. */
    week_pass?: { amount_naira: number; days: number } | null;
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
  // Read from location rather than useSearchParams so this page does not
  // need a Suspense boundary. Both rails remain available here.
  const [paymentChoice, setPaymentChoice] = useState<PaymentChoice>("oneoff");
  // ?plan=week arrives from the Week Pass links. It is only honoured once
  // the quote confirms a pass is on sale for this plan, below.
  const [wantsWeek, setWantsWeek] = useState(false);
  useEffect(() => {
    try {
      const q = new URLSearchParams(window.location.search);
      const v = q.get("pay");
      if (v === "paystack" || v === "usdt") {
        setPaymentChoice(v === "usdt" ? "usdt" : "oneoff");
      }
      if (q.get("plan") === "week") setWantsWeek(true);
    } catch { /* no query string is not an error */ }
  }, []);
  const weekPass = quote?.week_pass ?? null;
  // The Week Pass is listed only when the server's quote offers one: Diamond
  // has none, and none is sold once no approved price applies.
  const visibleOptions = PAYMENT_OPTIONS.filter((o) => o.id !== "week" || weekPass != null);
  useEffect(() => {
    // Preselect once. Leaving wantsWeek set would snap the choice back to
    // the pass every time the customer picked something else.
    if (wantsWeek && weekPass) {
      setPaymentChoice("week");
      setWantsWeek(false);
    }
    if (!weekPass && paymentChoice === "week" && quoteState !== "loading") {
      setPaymentChoice("oneoff");
    }
  }, [wantsWeek, weekPass, paymentChoice, quoteState]);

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
    if (usdtPayable === false && paymentChoice === "usdt") {
      setPaymentChoice("oneoff");
    }
  }, [usdtPayable, paymentChoice]);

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

  function idempotencyKeyFor(path: string, body: string): string {
    const request = `${path}\n${body}`;
    if (checkoutAttempt.current?.request !== request) {
      checkoutAttempt.current = { request, key: newIdempotencyKey() };
    }
    return checkoutAttempt.current.key;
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
  async function goToPaystack(recurring: boolean, duration: "month" | "week" = "month") {
    if (!user) return;
    if (!quote) {
      setError("We could not confirm the current Naira price. Retry the price check before continuing.");
      return;
    }
    if (checkoutInFlight.current) return;
    checkoutInFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      const apiUrl = process.env.NEXT_PUBLIC_API_URL || "";
      const path = "/subscribe/checkout";
      const callbackUrl = `${window.location.origin}/subscribe/callback?tier=${tier!.key}`;
      const body = JSON.stringify({
        email: user.email,
        tier: tier!.key,
        callback_url: callbackUrl,
        referred_by: getReferredBy(),
        recurring,
        duration,
      });
      const r = await fetch(`${apiUrl.replace(/\/$/, "")}${path}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": idempotencyKeyFor(path, body),
          ...(await authHeader()),
        },
        body,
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
      checkoutInFlight.current = false;
      setBusy(false);
    }
  }

  async function goToUsdt() {
    if (!user) return;
    if (!usdtPayable || usdtAmount == null || !usdtCoin) {
      setError("We could not confirm a payable USDT amount and network. Try again later or use Naira.");
      return;
    }
    if (checkoutInFlight.current) return;
    checkoutInFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      const apiUrl = process.env.NEXT_PUBLIC_API_URL || "";
      const path = "/subscribe/crypto/checkout";
      const body = JSON.stringify({
        email: user.email, tier: tier!.key,
        ...(usdtCoin ? { coin: usdtCoin } : {}),
      });
      const r = await fetch(`${apiUrl.replace(/\/$/, "")}${path}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": idempotencyKeyFor(path, body),
          ...(await authHeader()),
        },
        body,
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
      checkoutInFlight.current = false;
      setBusy(false);
    }
  }

  function choosePaymentWithKeyboard(
    event: KeyboardEvent<HTMLButtonElement>,
  ) {
    const keys = ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"];
    if (!keys.includes(event.key)) return;
    event.preventDefault();
    const options: PaymentChoice[] = visibleOptions.map((o) => o.id)
      .filter((id) => !(id === "usdt" && usdtPayable === false));
    const index = Math.max(0, options.indexOf(paymentChoice));
    const direction = event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 1;
    const nextIndex = event.key === "Home"
      ? 0
      : event.key === "End"
        ? options.length - 1
        : (index + direction + options.length) % options.length;
    setPaymentChoice(options[nextIndex]);
    const next = event.currentTarget.parentElement?.querySelector<HTMLButtonElement>(
      `[data-payment-choice="${options[nextIndex]}"]`,
    );
    next?.focus();
  }

  function continueToPayment() {
    if (paymentChoice === "recurring") return goToPaystack(true);
    if (paymentChoice === "oneoff") return goToPaystack(false);
    if (paymentChoice === "week") return goToPaystack(false, "week");
    return goToUsdt();
  }

  const choosingWeek = paymentChoice === "week" && weekPass != null;
  const paymentAmount = paymentChoice === "usdt"
    ? (usdtAmount == null ? "Checking price…" : `$${usdtAmount} USDT`)
    : choosingWeek
      ? formatNaira(weekPass!.amount_naira)
      : (quote ? formatNaira(quote.amount_naira) : "Checking price…");
  const paymentAccess = paymentChoice === "recurring"
    ? "Monthly access"
    : choosingWeek ? `${weekPass!.days} days` : "32 days";
  const paymentNext = paymentChoice === "recurring" ? "Renews monthly" : "No automatic renewal";
  const paymentReady = paymentChoice === "usdt"
    ? Boolean(usdtPayable && usdtAmount != null && usdtCoin)
    : paymentChoice === "week" ? choosingWeek : Boolean(quote);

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
            {quote && !choosingWeek && quote.amount_naira < quote.list_price && (
              <div className="text-body-sm text-ink-tertiary line-through">
                {formatNaira(quote.list_price)}/mo
              </div>
            )}
            <div className="font-display text-hero text-brand-gradient font-extrabold">
              {choosingWeek
                ? `${formatNaira(weekPass!.amount_naira)} for ${weekPass!.days} days`
                : quote
                  ? `${formatNaira(quote.amount_naira)}/mo`
                  : quoteState === "error"
                    ? "Price unavailable"
                    : "Checking current price…"}
            </div>
            {choosingWeek && quote && (
              <div className="text-caption text-ink-tertiary">
                Paid once. Or {formatNaira(quote.amount_naira)}/mo for the whole month.
              </div>
            )}
            {quote && !choosingWeek && quote.amount_naira < quote.list_price && (
              <div className="text-caption text-ds-accent font-semibold">
                {quote.grandfathered
                  ? "Your early member price — locked while you stay subscribed"
                  : "Early member price — locked while you stay subscribed"}
              </div>
            )}
          </div>
          <div className="text-ink-secondary text-body-sm">{formatPickAllowance(tier)}</div>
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

        <div className="space-y-4">
          <div>
            <h2 className="font-display text-h3 font-bold text-ink-primary">How would you like to pay?</h2>
            <p id="payment-choice-help" className="mt-1 text-caption text-ink-tertiary">
              Choose one option. You will review and complete the payment on the next screen.
            </p>
          </div>

          <div
            role="radiogroup"
            aria-label="Payment option"
            aria-describedby="payment-choice-help"
            className="space-y-2"
          >
            {visibleOptions.map((option) => {
              const selected = paymentChoice === option.id;
              const unavailable = option.id === "usdt" && usdtPayable === false;
              return (
                <button
                  key={option.id}
                  type="button"
                  role="radio"
                  data-payment-choice={option.id}
                  aria-checked={selected}
                  aria-disabled={unavailable}
                  disabled={unavailable}
                  tabIndex={selected ? 0 : -1}
                  onClick={() => setPaymentChoice(option.id)}
                  onKeyDown={choosePaymentWithKeyboard}
                  className={[
                    "motion-press flex min-h-[72px] w-full items-start gap-3 rounded-xl border p-3 text-left transition-colors",
                    "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ds-accent",
                    selected
                      ? "border-ds-accent bg-ds-accent/10"
                      : "border-outline-strong bg-surface-base hover:border-ng-green/60",
                    unavailable ? "cursor-not-allowed opacity-50" : "",
                  ].join(" ")}
                >
                  <span className={[
                    "mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-lg border",
                    selected ? "border-ds-accent/50 bg-ds-accent/15 text-ds-accent" : "border-outline-subtle text-ink-tertiary",
                  ].join(" ")}>
                    <option.Icon size={18} strokeWidth={2} aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-ink-primary">{option.title}</span>
                      <span className="rounded-md border border-outline-subtle px-1 py-0.5 text-[10px] font-bold uppercase tracking-wide text-ink-tertiary">
                        {option.badge}
                      </span>
                    </span>
                    <span className="mt-1 block text-caption leading-snug text-ink-tertiary">
                      {option.id === "week" && weekPass
                        ? option.detail.replace("{days}", String(weekPass.days))
                        : option.detail}
                    </span>
                  </span>
                  <span className="pt-2 text-ds-accent" aria-hidden="true">{selected ? "●" : "○"}</span>
                </button>
              );
            })}
          </div>

          {paymentChoice !== "usdt" && (
            <p className="rounded-lg border border-outline-subtle bg-surface-base/70 p-3 text-caption leading-relaxed text-ink-tertiary" role="note">
              Google Pay appears inside Paystack Checkout when your device,
              browser and saved Visa or Mastercard are supported.
            </p>
          )}

          {paymentChoice === "usdt" && usdtPayable === null && (
            <p className="text-caption text-ink-tertiary" role="status">Checking USDT network availability…</p>
          )}
          {paymentChoice === "usdt" && usdtPayable === false && (
            <p className="rounded-lg border border-ds-warn/40 bg-ds-warn/10 p-3 text-caption text-ink-secondary" role="alert">
              {usdtReason} Choose a Naira option above, or select a higher plan.
            </p>
          )}
          {paymentChoice === "usdt" && usdtPayable && usdtChains.length > 1 && (
            <div className="space-y-2">
              <div className="text-caption font-semibold text-ink-secondary">Choose the same network as your wallet</div>
              <div className="flex gap-2" role="group" aria-label="USDT network">
                {usdtChains.map((c) => (
                  <button
                    key={c.coin}
                    type="button"
                    onClick={() => setUsdtCoin(c.coin)}
                    aria-pressed={usdtCoin === c.coin}
                    className={
                      "flex-1 min-h-[44px] text-caption py-2 rounded-lg border transition-colors " +
                      (usdtCoin === c.coin
                        ? "border-ng-green bg-ds-accent/10 text-ink-primary"
                        : "border-outline-strong text-ink-tertiary hover:text-ink-primary")
                    }
                  >
                    {c.label.replace(/^USDT on /, "")}
                  </button>
                ))}
              </div>
              <p className="text-[11px] leading-snug text-ink-tertiary">
                Sending on a different network can permanently lose the payment.
              </p>
            </div>
          )}

          <section aria-label="Payment summary" className="rounded-xl border border-outline-subtle bg-surface-base/70 p-4">
            <h3 className="text-caption font-bold uppercase tracking-widest text-ink-tertiary">Payment summary</h3>
            <dl className="mt-3 grid grid-cols-1 gap-3 text-body-sm sm:grid-cols-3">
              <div><dt className="text-caption text-ink-tertiary">Pay today</dt><dd className="mt-0.5 font-semibold text-ink-primary">{paymentAmount}</dd></div>
              <div><dt className="text-caption text-ink-tertiary">Access</dt><dd className="mt-0.5 font-semibold text-ink-primary">{paymentAccess}</dd></div>
              <div><dt className="text-caption text-ink-tertiary">Next payment</dt><dd className="mt-0.5 font-semibold text-ink-primary">{paymentNext}</dd></div>
            </dl>
          </section>

          <button
            type="button"
            onClick={continueToPayment}
            disabled={busy || !paymentReady}
            className="motion-press w-full min-h-[50px] rounded-xl bg-gradient-brand px-5 py-3 font-semibold text-white shadow-glow-brand transition-all hover:brightness-110 disabled:opacity-50"
          >
            {busy
              ? (paymentChoice === "usdt" ? "Preparing secure payment…" : "Opening Paystack…")
              : paymentChoice === "usdt"
                ? "Continue with USDT"
                : "Continue securely with Paystack"}
          </button>

          <p className="text-center text-caption leading-relaxed text-ink-tertiary">
            BankerAI never receives or stores your card or bank details.
          </p>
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
