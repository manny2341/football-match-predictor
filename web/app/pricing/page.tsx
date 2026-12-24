import Link from "next/link";
import { Banknote, Check, ArrowRight, Gem, Undo2 } from "lucide-react";
import { HomeFaq } from "@/components/home/HomeFaq";
import { PaymentMethodChooser } from "@/components/pricing/PaymentMethodChooser";
import { PREMIUM_CARD, PREMIUM_CTA, PREMIUM_PLAN_KEY } from "@/components/pricing/planTone";
import { TIERS, TIER_INCLUDES } from "@/lib/tiers";
import { SUPPORTED_LEAGUES } from "@/lib/trackRecord";
import { fetchPricing, fetchUsdtPricing, formatNaira, planFrom, weekPassFrom, type PlanId } from "@/lib/pricing";
import { CinematicPageShell } from "@/components/CinematicPageShell";

/**
 * A real pricing page, because "/#pricing" was not one.
 *
 * A client said: "I don't know what comes with the paid tiers." The plans were
 * only ever rendered as a section two-thirds of the way down a 13,000px
 * landing page. There was no entry in the mobile navigation at all — not in
 * the tab bar, not in the More sheet — and the upgrade buttons on /picks went
 * straight to /subscribe/<tier>, a checkout for one plan with nothing to
 * compare it against. The information existed; no path led to it.
 *
 * This page is static, server-rendered, linkable and shareable — which matters
 * in a market where the answer to "what do I get?" is usually a WhatsApp
 * message with a link in it.
 *
 * Feature copy comes from lib/tiers.ts, the same source the landing cards and
 * Tier allowance reads. PRICES do not: they come from the API, which computes
 * them from the live paid-subscriber count, because the founding discount
 * closes on a number this page cannot know. A hardcoded price here would keep
 * advertising ₦1,500 after checkout had started charging ₦3,000.
 */
export const revalidate = 60;

export const metadata = {
  title: "Plans & pricing",
  // Deliberately free of specific amounts. This string is cached by search
  // engines and social previews for far longer than the founding window, and
  // a stale price in a snippet is the one people quote back at you.
  description:
    "Free forever with 3 published picks a day. Early member pricing on Silver, Gold and Diamond while the first 500 spots last. No card required to start.",
};

/** Each paid tier includes everything below it. Saying so once per card is
 *  what the old list left the reader to infer — and a reader comparing four
 *  stacked cards on a phone does not infer, they give up. */
const INCLUDES = TIER_INCLUDES;

export default async function PricingPage() {
  const snap = await fetchPricing();
  // International buyers had no way to learn USDT was accepted: this page
  // showed Naira only, and the pay-with-USDT button lives behind the login
  // on /subscribe/[tier]. Someone outside Nigeria saw a price in a currency
  // they do not hold and left before reaching the option that was built for
  // them. Null when the API cannot be reached — the line is omitted rather
  // than guessed.
  const usdt = await fetchUsdtPricing();
  const { founding_open: open, cap } = snap;
  const pricingAvailable = snap.available !== false;

  return (
    <CinematicPageShell variant="conversion" maxWidthClassName="max-w-6xl">
      <header className="cinematic-glass-card rounded-2xl border p-4 sm:p-5">
        <h1 className="font-display text-ds-xl font-bold text-ds-fg">Plans &amp; pricing</h1>
        <p className="mt-2 max-w-2xl text-ds-sm text-ds-muted leading-relaxed sm:mt-3">
          Every plan covers all {SUPPORTED_LEAGUES} leagues and the full public track
          record. What changes is how many predictions you see each day, and which
          tools you get. Start on the free plan — no card, and it stays free.
        </p>
      </header>

      {!pricingAvailable ? (
        <div className="mt-6 rounded-2xl border border-ds-warn/40 bg-ds-warn/10 px-4 py-3" role="alert">
          <p className="text-ds-sm font-semibold text-ds-fg">Current paid-plan prices are temporarily unavailable.</p>
          <p className="mt-1 text-ds-xs text-ds-muted">We will not guess a price that could differ from checkout. Refresh shortly; the free plan remains available.</p>
        </div>
      ) : open ? (
        <div
          className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-2xl border border-ds-accent/40 sm:mt-6 bg-ds-accent/10 px-4 py-3"
          role="status"
        >
          <span className="rounded-md bg-ds-accent px-2 py-0.5 text-[10px] font-bold uppercase tracking-widest text-ds-accent-fg">
            Early member price
          </span>
          {/* No running count. It was "485 of 500 spots left", which is one
              subtraction away from publishing how many paying customers the
              business has — to competitors and to every prospect deciding
              whether this thing has traction. The scarcity is real and worth
              stating; the tally is the owner's, and now lives behind
              /admin/stats. */}
          <span className="text-ds-sm font-semibold text-ds-fg">
            Introductory rate for the first {cap.toLocaleString("en-NG")} members
          </span>
          <span className="text-ds-xs text-ds-muted">
            Lock today&apos;s rate for as long as you stay subscribed.
          </span>
        </div>
      ) : (
        <p className="mt-6 text-ds-xs text-ds-muted">
          The early member offer closed after the first {cap.toLocaleString("en-NG")} members.
          These are the standard rates.
        </p>
      )}


      <div className="mt-5 grid gap-4 sm:mt-8 sm:grid-cols-2 lg:grid-cols-4">
        {TIERS.map((t) => {
          const includes = INCLUDES[t.key];
          const plan = planFrom(snap, t.key as PlanId);
          const week = weekPassFrom(snap, t.key as PlanId);
          return (
            <section
              key={t.key}
              aria-labelledby={`plan-${t.key}`}
              className={[
                "relative flex flex-col rounded-2xl border p-5",
                t.featured
                  ? "border-ds-accent/50 bg-ds-raised shadow-ds-2"
                  : t.key === PREMIUM_PLAN_KEY
                    ? `bg-ds-raised ${PREMIUM_CARD}`
                    : "border-ds-border bg-ds-raised",
              ].join(" ")}
            >
              {/* Pinned to the card's top edge, as on the homepage cards. In
                  the flow it pushed Gold's price 33px below the other three,
                  so the row of prices did not line up. */}
              {t.featured && (
                <span className="absolute -top-3 left-5 rounded-md border border-ds-accent/40 bg-ds-raised px-2 py-0.5 text-[10px] font-bold uppercase tracking-widest text-ds-accent">
                  Most popular
                </span>
              )}

              <h2 id={`plan-${t.key}`} className="flex items-center gap-2 font-display text-ds-lg font-bold text-ds-fg">
                {t.key === PREMIUM_PLAN_KEY && (
                  <Gem size={16} strokeWidth={2} aria-hidden="true" className="text-ds-accent" />
                )}
                {t.label}
              </h2>

              {/* The struck list price has its own line, reserved on every
                  card (empty on Free), so each price, "/month" and the rows
                  below sit at the same height across the four. Inline,
                  Diamond's "₦15,000 ₦10,000 /month" could not fit a
                  quarter-width card: "/month" wrapped and its rows sat lower. */}
              <div className="mt-2 h-5 text-ds-sm leading-5 text-ds-muted">
                {pricingAvailable && plan.discounted && (
                  <span className="line-through decoration-ds-muted/60">{formatNaira(plan.list_price)}</span>
                )}
              </div>
              <div className="flex min-h-9 flex-wrap items-baseline gap-x-2 gap-y-1">
                <span className={`font-display leading-none font-extrabold tracking-tight text-ds-fg ${pricingAvailable || plan.price === 0 ? "text-[30px]" : "text-ds-base"}`}>
                  {pricingAvailable || plan.price === 0 ? formatNaira(plan.price) : "Price unavailable"}
                </span>
                <span className="text-ds-xs text-ds-muted">
                  {plan.price === 0 ? "forever" : pricingAvailable ? "/month" : ""}
                </span>
              </div>

              {usdt?.amounts[t.key] != null && (
                <div className="mt-2 text-[11px] text-ds-muted">
                  or <b className="text-ds-fg">${usdt.amounts[t.key]}</b> in USDT
                </div>
              )}

              {pricingAvailable && plan.discounted && (
                <div className="mt-2 flex flex-col gap-1">
                  <span className="w-fit rounded-md border border-ds-accent/40 bg-ds-accent/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-widest text-ds-accent">
                    Early member saving −{plan.discount_pct}%
                  </span>
                  <span className="text-[11px] leading-snug text-ds-muted">
                    Locked at this rate while subscribed
                  </span>
                </div>
              )}

              {/* Weekly, for punters who buy data and tips by the week. Only
                  when the live snapshot offers a pass for this plan. */}
              {week && (
                <Link
                  href={`/subscribe/${t.key}?plan=week`}
                  className="mt-2 inline-flex min-h-[44px] w-fit items-center text-ds-xs text-ds-muted underline-offset-2 hover:text-ds-fg hover:underline"
                >
                  or&nbsp;<b className="text-ds-fg">{formatNaira(week.price)} for {week.days} days</b>, paid once
                </Link>
              )}
              <div className="mt-4 inline-flex w-fit items-center gap-1 rounded-lg border border-ds-border bg-ds-base px-2 py-2 text-ds-xs font-semibold text-ds-fg">
                <span className="h-1.5 w-1.5 rounded-full bg-ds-accent" aria-hidden="true" />
                {t.picks_per_day}
              </div>

              {includes && (
                <p className="mt-4 text-ds-xs font-semibold text-ds-muted">{includes}</p>
              )}

              <ul className={`${includes ? "mt-2" : "mt-4"} flex-1 space-y-2 text-ds-xs leading-snug text-ds-muted`}>
                {t.features.map((f) => (
                  <li key={f} className="relative pl-5">
                    <Check
                      size={13}
                      strokeWidth={2.5}
                      aria-hidden="true"
                      className="absolute left-0 top-[2px] text-ds-accent"
                    />
                    {f}
                  </li>
                ))}
              </ul>

              {t.key !== "free" && !pricingAvailable ? (
                <span className="mt-5 flex min-h-[44px] items-center justify-center rounded-ds-md border border-ds-border text-ds-sm font-semibold text-ds-muted" aria-disabled="true">
                  Temporarily unavailable
                </span>
              ) : (
                <Link
                  href={t.key === "free" ? "/signup" : `/subscribe/${t.key}`}
                  className={[
                    "motion-press mt-5 flex items-center justify-center gap-2",
                    "min-h-[44px] rounded-ds-md px-4 text-ds-sm font-semibold transition-colors",
                    t.featured
                      ? "bg-ds-accent text-ds-accent-fg hover:brightness-[1.08]"
                      : t.key === PREMIUM_PLAN_KEY
                        ? PREMIUM_CTA
                        : "border border-ds-border-strong text-ds-fg hover:border-ds-accent hover:bg-ds-hover",
                  ].join(" ")}
                >
                  {t.key === "free" ? "Start free" : `Choose ${t.label}`}
                  <ArrowRight size={15} strokeWidth={2} aria-hidden="true" />
                </Link>
              )}
            </section>
          );
        })}
      </div>

      {/* Below the plans, not above them: every card already carries its USDT
          amount, and above the grid this note pushed the first price to the
          second screen on a phone. */}
      {usdt && (
        <div
          className="mt-6 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-2xl border border-ds-border bg-ds-raised px-4 py-3"
          role="note"
        >
          <span className="text-ds-sm font-semibold text-ds-fg">
            Paying from outside Nigeria?
          </span>
          <span className="text-ds-sm text-ds-muted">
            Subscribe in USDT on {usdt.networks.join(" or ")}. No card needed.
          </span>
        </div>
      )}

      {/* Moved here from the homepage with the questions below, so the plans,
          how to pay and what people ask first are on one page. */}
      {pricingAvailable && (
        <PaymentMethodChooser
          plans={TIERS.filter((t) => t.key !== "free").map((t) => ({ key: t.key, label: t.label }))}
          defaultPlan={(TIERS.find((t) => t.featured) ?? TIERS[1]).key}
        />
      )}
      <ul className="mt-6 flex flex-wrap items-center gap-2 text-ds-xs text-ds-muted">
        <li className="inline-flex items-center gap-1 rounded-ds-full border border-ds-border bg-ds-raised px-3 py-2"><Undo2 size={15} strokeWidth={2} aria-hidden="true" /> Cancel anytime</li>
        <li className="inline-flex items-center gap-1 rounded-ds-full border border-ds-border bg-ds-raised px-3 py-2"><Banknote size={15} strokeWidth={2} aria-hidden="true" /> Prices in Nigerian Naira</li>
      </ul>

      <section className="mt-10 rounded-2xl border border-ds-border bg-ds-raised p-5">
        <h2 className="font-display text-ds-base font-semibold text-ds-fg">
          What every plan includes
        </h2>
        <ul className="mt-3 grid gap-2 sm:grid-cols-2 text-ds-sm text-ds-muted">
          {[
            `All ${SUPPORTED_LEAGUES} leagues`,
            "Predictions published before kickoff",
            "The full public track record — wins and losses",
            "Plain-English reasoning on every pick",
          ].map((f) => (
            <li key={f} className="relative pl-5">
              <Check size={14} strokeWidth={2.5} aria-hidden="true" className="absolute left-0 top-[3px] text-ds-accent" />
              {f}
            </li>
          ))}
        </ul>
      </section>

      <HomeFaq />

      <p className="mt-6 text-ds-xs text-ds-muted leading-relaxed max-w-2xl">
        {pricingAvailable && open && (
          <>
            Early member pricing ends once {cap.toLocaleString("en-NG")} members have
            subscribed. Your rate is locked at whatever you first pay and stays
            locked while you remain subscribed to that plan — if you cancel and
            come back after the window closes, the standard rate applies.{" "}
          </>
        )}
        Cancel any time from your account; access continues to the end of the
        current cycle. BankerAI is informational: we are not a bookmaker, we do not
        take bets and we do not hold your money. 18+.{" "}
        <Link href="/track-record" className="inline-flex min-h-[44px] items-center underline underline-offset-2 hover:text-ds-fg">
          Read the track record
        </Link>{" "}
        before you decide.
      </p>
    </CinematicPageShell>
  );
}
