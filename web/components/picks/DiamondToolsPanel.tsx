import Link from "next/link";
import { Gem, Target, Ticket } from "lucide-react";

/**
 * The accountable replacement for the retired Top-5 backtest panel.
 *
 * This describes tools the Diamond plan actually grants.  It deliberately
 * contains no performance number: public results belong to the settled
 * picks_history ledger on Track Record, not to a reconstructed backtest.
 */
export function DiamondToolsPanel() {
  return (
    <section
      id="diamond-tools"
      aria-labelledby="diamond-tools-title"
      className="scroll-mt-24 rounded-ds-xl border border-ds-accent/30 bg-ds-raised p-5 sm:p-6"
    >
      <div className="flex items-start gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-ds-full bg-ds-accent/12 text-ds-accent">
          <Gem size={19} strokeWidth={2} aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <div className="text-ds-xs font-semibold uppercase tracking-[0.12em] text-ds-accent">
            Diamond decision tools
          </div>
          <h2 id="diamond-tools-title" className="mt-1 font-display text-ds-xl font-bold text-ds-fg">
            Go deeper on the matches you choose
          </h2>
          <p className="mt-1 max-w-2xl text-ds-sm leading-relaxed text-ds-muted">
            Compare editable accumulator approaches, or inspect every correct-score outcome to
            5–5 with model fair odds and exact total-goal estimates.
          </p>
        </div>
      </div>

      <div className="mt-5 grid gap-3 sm:grid-cols-2">
        <Link
          href="/accumulator"
          className="group rounded-ds-lg border border-ds-border bg-ds-inset p-4 transition-colors hover:border-ds-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ds-accent/60"
        >
          <Ticket size={18} className="text-ds-accent" aria-hidden="true" />
          <div className="mt-3 font-semibold text-ds-fg">Diamond Accumulator Lab</div>
          <p className="mt-1 text-ds-xs leading-relaxed text-ds-muted">
            Compare 5, 8, 10 or 15-leg approaches and replace individual selections.
          </p>
          <span className="mt-3 inline-flex min-h-11 items-center text-ds-sm font-semibold text-ds-accent">
            Open the Lab <span aria-hidden="true">→</span>
          </span>
        </Link>

        <Link
          href="/predict"
          className="group rounded-ds-lg border border-ds-border bg-ds-inset p-4 transition-colors hover:border-ds-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ds-accent/60"
        >
          <Target size={18} className="text-ds-accent" aria-hidden="true" />
          <div className="mt-3 font-semibold text-ds-fg">Full scoreline breakdown</div>
          <p className="mt-1 text-ds-xs leading-relaxed text-ds-muted">
            Analyse every score to 5–5, the top 10 fair odds and exact total goals.
          </p>
          <span className="mt-3 inline-flex min-h-11 items-center text-ds-sm font-semibold text-ds-accent">
            Analyse a match <span aria-hidden="true">→</span>
          </span>
        </Link>
      </div>

      <p className="mt-4 text-ds-xs leading-relaxed text-ds-subtle">
        For published wins and losses, use the public Track Record. Performance figures are never
        inferred from this tool panel.
      </p>
    </section>
  );
}
