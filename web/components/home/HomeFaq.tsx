import Link from "next/link";
import { ChevronDown } from "lucide-react";
import { ANONYMOUS_PREDICTS_PER_DAY, FREE_PICKS_PER_DAY, FREE_PREDICTS_PER_DAY } from "@/lib/tiers";

/**
 * The questions a first-time visitor asks before paying. Every answer states
 * how the product behaves today; allowances come from lib/tiers.ts so a
 * change there cannot leave this page quoting the old number.
 *
 * Native <details>: keyboard-operable, works before hydration, and needs no
 * state. It is a disclosure, not one of the form controls components/ui owns.
 */
const FAQ: { q: string; a: React.ReactNode }[] = [
  {
    q: "Is BankerAI a bookmaker?",
    a: <>No. We don&apos;t accept, hold or settle bets. BankerAI sells football analysis: the chance of each result, the fair odds and the reasons behind them. Where you play, and whether you play at all, is your call.</>,
  },
  {
    q: "How do I know the record is real?",
    a: <>Every pick we publish is saved with its date and price before kickoff, then graded automatically once the official result is in. Wins and losses both stay on the <Link href="/track-record" className="font-semibold text-ds-accent underline underline-offset-2">Track Record</Link>. A match that is postponed or can&apos;t be scored is excluded rather than counted either way.</>,
  },
  {
    q: "Does a high percentage mean a sure win?",
    a: <>No. An 80% estimated chance means the pick is expected to lose about one time in five. That is why we show the fair odds and the risks, not just a number, and why every loss stays on the record.</>,
  },
  {
    q: "Can I use it for free?",
    a: <>Yes. You can check {ANONYMOUS_PREDICTS_PER_DAY} matches without an account. A free account gives you {FREE_PREDICTS_PER_DAY} match checks and {FREE_PICKS_PER_DAY} published picks a day, with no card needed.</>,
  },
  {
    q: "How do I pay?",
    a: <>In Naira through Paystack, by card, bank transfer or eligible Google Pay. Outside Nigeria you can pay in USDT. Prices are on the <Link href="/pricing" className="font-semibold text-ds-accent underline underline-offset-2">plans page</Link>.</>,
  },
  {
    q: "Can I cancel?",
    a: <>Yes, any time, from your account page. Future renewals stop, and your plan stays active until the end of the period you paid for.</>,
  },
];

export function HomeFaq() {
  return (
    <section aria-labelledby="home-faq" className="border-t border-ds-border py-12 md:py-16">
      <div className="text-ds-xs font-medium uppercase tracking-wide text-ds-subtle">Questions</div>
      <h2 id="home-faq" className="mt-2 font-display text-ds-xl font-bold text-ds-fg">Before you start</h2>
      <div className="home-feature-panel mt-6 divide-y divide-ds-border rounded-ds-xl border">
        {FAQ.map(({ q, a }) => (
          <details key={q} className="group px-5 sm:px-6">
            <summary className="flex min-h-[56px] cursor-pointer list-none items-center justify-between gap-4 py-3 text-ds-sm font-semibold text-ds-fg focus:outline-none focus-visible:ring-2 focus-visible:ring-ds-accent/60 [&::-webkit-details-marker]:hidden">
              {q}
              <ChevronDown size={18} strokeWidth={2} aria-hidden="true" className="shrink-0 text-ds-subtle transition-transform group-open:rotate-180" />
            </summary>
            <p className="pb-4 text-ds-sm leading-relaxed text-ds-muted">{a}</p>
          </details>
        ))}
      </div>
    </section>
  );
}
