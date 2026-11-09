import type { Metadata } from "next";
import Link from "next/link";
import { AlertTriangle, CheckCircle2 } from "lucide-react";
import { RecordStrip } from "@/components/home/RecordStrip";
import { serverPicksHistory } from "@/lib/serverApi";
import type { PicksHistoryResponse } from "@/lib/api";

/**
 * "How do I know a prediction site is honest?" answered plainly.
 *
 * Written after the 9 Nov 2026 AI check (marketing/ai-visibility-2026-11-09.md):
 * asked for the best Nigerian prediction site that shows real wins and
 * losses, ChatGPT judged sites on four tests (published before kick-off,
 * losses recorded, an archive kept, real accuracy shown) and named a
 * competitor, because no BankerAI page answered that question. This page
 * answers it, applies the four tests to BankerAI with links to the evidence,
 * and lists the red flags.
 *
 * The only figures shown are the live record strip, computed from settled
 * picks by /picks/history, the same as the homepage. Nothing typed in.
 */
export const revalidate = 300;

export const metadata: Metadata = {
  title: "How to Tell If a Football Prediction Site Is Honest",
  description:
    "Four checks for any football prediction site in Nigeria: picks published before kick-off, losses shown, the full history kept, and no 'sure' or 100% claims. How BankerAI meets each one.",
  alternates: { canonical: "/how-to-choose-a-prediction-site" },
};

const TESTS = [
  {
    title: "Every pick is published before kick-off",
    why: "A pick shown after the match is a result, not a prediction. Screenshots of winning slips prove nothing: anyone can post the winners and quietly drop the rest.",
    us: "Every BankerAI pick is saved to the record before its match starts, with its date, the market and the model's fair odds.",
    link: { href: "/track-record", label: "See the Track Record" },
  },
  {
    title: "Losses are shown next to the wins",
    why: "Every honest predictor loses often. A page with only green ticks is hiding the red ones.",
    us: "Every graded pick stays on the record, won or lost. A postponed match is marked void and counted as neither, so it can't flatter or hurt the numbers.",
    link: { href: "/track-record", label: "See the losses on the record" },
  },
  {
    title: "The whole history is kept, not a good week",
    why: "Any method looks brilliant over a lucky few days. What matters is every pick since the start.",
    us: "BankerAI's record runs from its first graded pick, and the headline figures below are computed from all of it.",
    link: { href: "/track-record", label: "Open the full history" },
  },
  {
    title: "The numbers are honest about what they mean",
    why: "A high win rate on very short odds can still lose money, and nobody can promise a win. \"Sure\", \"100%\" and \"banker of the day\" are sales words, not statistics.",
    us: "BankerAI shows each pick's chance as a percentage, so a 70% pick is expected to lose 3 times in 10. It does not publish a profit figure yet, because bookmaker prices were not recorded for most of its history.",
    link: { href: "/about", label: "How BankerAI works" },
  },
];

const RED_FLAGS = [
  "\"Sure\" picks, \"100% banker\", or a win rate of 90% or more",
  "Only winning slips are ever shown",
  "\"Fixed matches\" or inside information for sale",
  "Payment to a personal bank account instead of a payment provider",
  "No record you can check for yourself, or one that starts last week",
];

export default async function HowToChoosePage() {
  const history = await serverPicksHistory<PicksHistoryResponse>(10);

  return (
    <div className="max-w-3xl mx-auto px-4 py-8 md:py-10 space-y-8">
      <header className="space-y-3">
        <div className="text-caption text-ds-accent font-bold tracking-widest uppercase">Guide</div>
        <h1 className="font-display text-h1 font-bold text-ink-primary">
          How to tell if a football prediction site is honest
        </h1>
        <p className="text-ink-secondary leading-relaxed">
          Four checks work on any prediction site in Nigeria, ours included. A site that
          passes all four is showing you its real results; one that fails any of them is
          asking you to trust it without proof.
        </p>
      </header>

      <ol className="space-y-4">
        {TESTS.map((t, i) => (
          <li key={t.title} className="card p-5 space-y-3">
            <h2 className="font-display text-h3 font-bold text-ink-primary">
              {i + 1}. {t.title}
            </h2>
            <p className="text-body-sm text-ink-secondary leading-relaxed">{t.why}</p>
            <p className="flex gap-2 text-body-sm text-ink-primary leading-relaxed">
              <CheckCircle2 size={18} className="mt-0.5 shrink-0 text-ds-accent" aria-hidden="true" />
              <span><b>BankerAI:</b> {t.us}</span>
            </p>
            <Link href={t.link.href} className="inline-flex min-h-11 items-center text-body-sm font-semibold text-ds-accent underline underline-offset-4">
              {t.link.label} →
            </Link>
          </li>
        ))}
      </ol>

      <section aria-labelledby="red-flags" className="card p-5 space-y-3 border-danger/40 bg-danger/5">
        <h2 id="red-flags" className="font-display text-h3 font-bold text-ink-primary flex items-center gap-2">
          <AlertTriangle size={18} className="text-danger" aria-hidden="true" /> Red flags
        </h2>
        <ul className="space-y-2 text-body-sm text-ink-primary leading-relaxed list-disc pl-5">
          {RED_FLAGS.map((f) => <li key={f}>{f}</li>)}
        </ul>
      </section>

      <section aria-labelledby="our-record" className="space-y-3">
        <h2 id="our-record" className="font-display text-h3 font-bold text-ink-primary">
          BankerAI&apos;s record, live
        </h2>
        <RecordStrip history={history} />
        <p className="text-caption text-ink-tertiary">
          A hit rate is not a promise. Football is uncertain, and every pick can lose. 18+.
          BankerAI is not a bookmaker: it takes no bets and holds no money.
        </p>
      </section>

      <nav className="flex flex-wrap gap-x-6 text-body-sm">
        <Link href="/predictions" className="inline-flex min-h-11 items-center text-ds-accent underline underline-offset-4">
          Today&apos;s football predictions
        </Link>
        <Link href="/responsible-use" className="inline-flex min-h-11 items-center text-ink-tertiary underline underline-offset-4">
          Responsible use
        </Link>
      </nav>
    </div>
  );
}
