"use client";

/**
 * Choose how to pay, after choosing what to buy.
 *
 * The homepage used to compress both payment rails into a trust strip —
 * "Card & transfer via Paystack", "Or pay with USDT" — sitting beside
 * "Cancel anytime" and "Prices in Nigerian Naira". Four pills of equal
 * weight, two of which were payment routes and two of which were
 * reassurances, so the one distinction that actually matters (which rail
 * applies to you) read as trivia.
 *
 * It matters because the rails are not interchangeable. Paystack has
 * declined international payments for this business category, so a
 * subscriber outside Nigeria cannot use it at all — and USDT was built for
 * them and left undiscoverable behind the login.
 *
 * This owns no payment logic. It routes to /subscribe/[tier] with the chosen
 * method in the query string; that page still runs both checkouts exactly as
 * it did.
 */
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { track } from "@vercel/analytics";
import { Check, CreditCard, Wallet } from "lucide-react";

export type PayMethod = "paystack" | "usdt";

/** Paid plans only — free has no checkout to send anyone to. */
type PlanOption = { key: string; label: string };

const METHODS = [
  {
    id: "paystack" as const,
    region: "Nigeria",
    title: "Pay with Paystack",
    description: "Pay in Naira with card (including American Express), bank transfer or eligible Google Pay.",
    audience: "For customers in Nigeria",
    cta: "Continue with Paystack",
    Icon: CreditCard,
  },
  {
    id: "usdt" as const,
    region: "International",
    title: "Pay with USDT",
    description: "Pay with cryptocurrency from anywhere.",
    audience: "For customers outside Nigeria",
    cta: "Continue with USDT",
    Icon: Wallet,
  },
];

export function PaymentMethodChooser({
  plans,
  defaultPlan,
}: {
  plans: PlanOption[];
  defaultPlan: string;
}) {
  const router = useRouter();
  const [method, setMethod] = useState<PayMethod | null>(null);
  const [plan, setPlan] = useState(defaultPlan);
  const viewed = useRef(false);

  // One view event per mount, matching how landing_view is fired.
  useEffect(() => {
    if (viewed.current) return;
    viewed.current = true;
    track("payment_method_view", {});
  }, []);

  function choose(next: PayMethod) {
    setMethod(next);
    track("payment_method_selected", { method: next });
  }

  function go(next: PayMethod) {
    track("checkout_started", { from: "home_pricing", method: next, tier: plan });
    router.push(`/subscribe/${plan}?pay=${next}`);
  }

  return (
    <section aria-labelledby="pay-how" className="mt-12">
      <div className="text-center max-w-2xl mx-auto">
        <h3 id="pay-how" className="font-display text-ds-lg font-bold text-ds-fg">
          Choose how you want to pay
        </h3>
        <p className="mt-1.5 text-body-sm text-ink-secondary">
          Select the payment method that works for you.
        </p>
      </div>

      {/* Which plan the buttons below continue to. Names only — the cards
          above own the prices and features, and repeating them here would
          give the reader two places to compare and one to mistrust. */}
      <div className="mt-5 flex flex-col items-center gap-2">
        <span id="pay-plan-label" className="text-caption text-ink-tertiary">
          Continuing with
        </span>
        <div
          role="radiogroup"
          aria-labelledby="pay-plan-label"
          className="inline-flex flex-wrap justify-center gap-1.5 rounded-ds-full border border-outline-subtle bg-surface-raised/60 p-1"
        >
          {plans.map((p, index) => {
            const active = p.key === plan;
            return (
              <button
                key={p.key}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => setPlan(p.key)}
                tabIndex={active ? 0 : -1}
                onKeyDown={(event) => {
                  const keys = ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"];
                  if (!keys.includes(event.key)) return;
                  event.preventDefault();
                  const direction = event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 1;
                  const nextIndex = event.key === "Home"
                    ? 0
                    : event.key === "End"
                      ? plans.length - 1
                      : (index + direction + plans.length) % plans.length;
                  setPlan(plans[nextIndex].key);
                  const radios = event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>("[role='radio']");
                  radios?.[nextIndex]?.focus();
                }}
                className={[
                  "motion-press min-h-11 rounded-ds-full px-3.5 py-1.5 text-caption font-semibold transition-colors",
                  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ds-accent",
                  active
                    ? "bg-ds-accent text-ds-accent-fg"
                    : "text-ink-secondary hover:text-ink-primary",
                ].join(" ")}
              >
                {p.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-2">
        {METHODS.map((m) => {
          const selected = method === m.id;
          return (
            <div
              key={m.id}
              className={[
                "flex h-full flex-col rounded-2xl border p-5 transition-all duration-200",
                selected
                  ? "border-ds-accent bg-ds-accent/[0.07] ring-1 ring-ds-accent/30"
                  : "border-ds-border bg-ds-raised hover:border-outline-strong",
              ].join(" ")}
            >
              <div className="flex items-start justify-between gap-3">
                <span className="inline-flex items-center gap-2">
                  <m.Icon
                    size={18}
                    strokeWidth={2}
                    aria-hidden="true"
                    className={selected ? "text-ds-accent" : "text-ink-tertiary"}
                  />
                  <span className="rounded-md border border-outline-subtle px-2 py-0.5 text-[10px] font-bold uppercase tracking-widest text-ink-tertiary">
                    {m.region}
                  </span>
                </span>

                {/* Selection is announced in text as well as colour, so it
                    does not depend on being able to see the green. */}
                {selected && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-ds-accent">
                    <Check size={14} strokeWidth={2.5} aria-hidden="true" />
                    Selected
                  </span>
                )}
              </div>

              <h4 className="mt-3 font-display text-h3 font-bold text-ink-primary">
                {m.title}
              </h4>
              <p className="mt-1 text-body-sm text-ink-secondary">{m.description}</p>
              <p className="mt-1 text-caption text-ink-tertiary">{m.audience}</p>

              <div className="mt-5 flex-1" />

              {selected ? (
                <button
                  type="button"
                  onClick={() => go(m.id)}
                  className="motion-press block w-full rounded-xl bg-ds-accent py-3 text-center text-body-sm font-semibold text-ds-accent-fg transition-all hover:brightness-[1.08] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ds-accent"
                >
                  {m.cta}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => choose(m.id)}
                  aria-pressed={false}
                  className="motion-press block w-full rounded-xl border border-outline-strong py-3 text-center text-body-sm font-semibold text-ink-primary transition-all hover:border-ng-green/60 hover:bg-surface-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ds-accent"
                >
                  Choose {m.title.replace("Pay with ", "")}
                </button>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
